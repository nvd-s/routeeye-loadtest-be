const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { history, summarize, MetricsTail } = require('./metrics.cjs');
const { preflight } = require('../cloud.cjs');
const root = path.resolve(__dirname, '..');
const port = Number(process.env.LOAD_UI_PORT || 4178);
const token = crypto.randomBytes(24).toString('hex');
const detailCache = new Map();
let active = null, tail = null, updating = false;
const k6 = process.env.K6_BIN || path.resolve(root, '../../../.tools/k6/k6-v2.4.0-windows-amd64/k6.exe');
function send(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); }
function locked() {
  try { const { pid } = JSON.parse(fs.readFileSync(path.join(root, '.local/active-run.json'))); process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}
function start(users, seconds, cloud = false) {
  const state = { id: crypto.randomUUID(), users, seconds, status: 'preparing', launchedAt: new Date().toISOString(), elapsedSeconds: 0, activeStreams: 0, streamErrors: 0, live: null };
  const child = spawn(process.execPath, [path.join(root, 'run.cjs'), String(users), String(seconds), ...(cloud ? ['--cloud'] : [])], { cwd: path.resolve(root, '../..'), stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  active = { ...state, child }; tail = null;
  child.stdout.resume(); child.stderr.resume();
  child.on('message', message => {
    if (message.type === 'cloud') { active.cloud = message.cloud; }
    else if (message.type === 'prepared') {
      active.directory = message.directory; active.startedAt = message.startedAt; active.counts = message.counts; active.status = active.status === 'stopping' ? 'stopping' : 'running';
      tail = new MetricsTail(message.directory, message.startedAt);
    } else if (message.type === 'progress') Object.assign(active, { elapsedSeconds: message.elapsedSeconds, activeStreams: message.activeStreams, streamErrors: message.streamErrors });
    else if (message.type === 'complete') active.cancelled = message.cancelled;
  });
  child.on('error', () => { active.status = 'error'; active.error = 'Could not start the local test process.'; });
  child.on('close', async () => {
    const state = active;
    try {
      while (updating) await new Promise(resolve => setTimeout(resolve, 25));
      await tail?.update();
      if (tail) state.live = tail.snapshot();
      if (tail && state.directory) fs.writeFileSync(path.join(root, 'results', state.directory, 'ui-metrics.json'), JSON.stringify(state.live));
      const result = state.directory && summarize(state.directory);
      state.status = state.cancelled || state.status === 'stopping' ? 'stopped' : result?.status || 'error';
      if (!result) state.error = state.status === 'stopped' ? null : 'Test could not prepare. Check dev connectivity, saved credentials, and whether another test is running.';
    } catch { state.status = state.cancelled || state.status === 'stopping' ? 'stopped' : 'error'; state.error = state.status === 'stopped' ? null : 'Test ended without a complete summary. Available measurements are retained.'; }
    state.child = null;
  });
}
const tick = setInterval(async () => {
  if (!tail || updating || !active?.child) return;
  updating = true;
  try { await tail.update(); active.live = tail.snapshot(); } catch { active.metricWarning = 'Waiting for the metrics file to become readable.'; }
  finally { updating = false; }
}, 2000);
const server = http.createServer(async (req, res) => {
  const host = req.headers.host;
  if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(host)) return send(res, 403, { error: 'Local access only' });
  const url = new URL(req.url, `http://${host}`);
  if (req.method === 'GET' && url.pathname === '/api/state') {
    const { child, ...state } = active || {};
    return send(res, 200, { token, config: { target: 'https://dev-api.routeeye.io/api', maxUsers: 200, credentialsReady: fs.existsSync(path.join(root, '.local/credentials.json')), k6Ready: fs.existsSync(k6) },
      busy: Boolean(child) || locked(), active: active ? state : null, history: history() });
  }
  if (req.method === 'GET' && url.pathname === '/api/run') {
    const id = url.searchParams.get('id');
    const saved = history().find(r => r.id === id);
    if (!saved) return send(res, 404, { error: 'Saved run not found' });
    try {
      if (!detailCache.has(id)) {
        const reader = new MetricsTail(id, saved.startedAt); await reader.update();
        detailCache.set(id, reader.snapshot());
        if (detailCache.size > 8) detailCache.delete(detailCache.keys().next().value);
      }
      return send(res, 200, { ...saved, live: detailCache.get(id) });
    } catch { return send(res, 500, { error: 'Could not read measurements for this run.' }); }
  }
  if (req.method === 'POST') {
    if (req.headers.origin !== `http://${host}` || req.headers['x-load-control'] !== token) return send(res, 403, { error: 'Open the local test console to control runs.' });
    let body = '';
    try {
      for await (const chunk of req) { body += chunk; if (body.length > 2048) return send(res, 413, { error: 'Request too large' }); }
      const data = JSON.parse(body || '{}');
      if (url.pathname === '/api/start') {
        if (!Number.isInteger(data.users) || data.users < 1 || data.users > 200 || !Number.isInteger(data.seconds) || data.seconds < 65 || data.seconds > 1800) return send(res, 400, { error: 'Choose 1–200 users and a duration of 65–1800 seconds.' });
        if (active?.child || locked()) return send(res, 409, { error: 'A test is already running. Wait or stop it first.' });
        if (!fs.existsSync(k6) || !fs.existsSync(path.join(root, '.local/credentials.json'))) return send(res, 400, { error: 'Complete the local k6 and credential setup in test/load/README.md first.' });
        if (data.cloud !== undefined && typeof data.cloud !== 'boolean') return send(res, 400, { error: 'Cloud must be true or false.' });
        if (data.cloud) {
          try { preflight(k6); } catch (error) { return send(res, 400, { error: error.message }); }
        }
        start(data.users, data.seconds, data.cloud); return send(res, 202, { id: active.id });
      }
      if (url.pathname === '/api/stop') {
        if (!active?.child) return send(res, 409, { error: 'No UI-started test is running.' });
        active.status = 'stopping'; active.child.send({ type: 'stop' }); return send(res, 202, { stopping: true });
      }
    } catch { return send(res, 400, { error: 'Invalid request' }); }
  }
  const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
  if (req.method === 'GET' && files[url.pathname]) {
    const [file, type] = files[url.pathname];
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    return fs.createReadStream(path.join(__dirname, file)).pipe(res);
  }
  return send(res, 404, { error: 'Not found' });
});
// Dashboard console paused; original listener retained for later restoration.
// server.listen(port, '127.0.0.1', () => console.log(`RouteEye Load Console: http://127.0.0.1:${port}`));
clearInterval(tick);
require('../dashboard-disabled.cjs');
server.on('error', error => { console.error(error.message); process.exitCode = 1; clearInterval(tick); });
process.on('SIGINT', () => { if (active?.child?.connected) active.child.send({ type: 'stop' }); clearInterval(tick); server.close(); });
