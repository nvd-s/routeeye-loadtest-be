// Orchestrates k6 REST traffic plus one persistent SSE connection per dashboard session.
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { spawn, execFile } = require('node:child_process');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const os = require('node:os');
const { argumentsForRun, preflight, runURL } = require('./cloud.cjs');
const cloudEnabled = process.argv.includes('--cloud');
const cloud = { enabled: cloudEnabled, execution: 'local', url: null, sseIncluded: false };
const root = __dirname;
const users = Number(process.argv[2] || 1);
const seconds = Number(process.argv[3] || 65);
if (!Number.isInteger(users) || users < 1 || users > 200 || !Number.isInteger(seconds) || seconds < 10 || seconds > 1800) throw new Error('Usage: node test/load/run.cjs USERS(1..200) SECONDS(10..1800)');
const k6 = process.env.K6_BIN || path.resolve(root, '../../../.tools/k6/k6-v2.4.0-windows-amd64/k6.exe');
if (!fs.existsSync(k6)) throw new Error('Set K6_BIN to the k6 executable');
function notify(message) { if (process.connected) process.send(message); }
async function main() {
if (cloudEnabled) preflight(k6);
const lock = path.join(root, '.local/active-run.json');
fs.mkdirSync(path.dirname(lock), { recursive: true });
try {
  const previous = JSON.parse(fs.readFileSync(lock));
  let alive = true;
  try { process.kill(previous.pid, 0); } catch (error) { alive = error.code === 'EPERM'; }
  if (alive) throw new Error('Another dashboard test is already running');
  fs.unlinkSync(lock);
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const handle = fs.openSync(lock, 'wx');
fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })); fs.closeSync(handle);
process.on('exit', () => {
  try { if (JSON.parse(fs.readFileSync(lock)).pid === process.pid) fs.unlinkSync(lock); } catch { /* No unrelated files are removed. */ }
});
let cancelled = false, currentChild, cleanup = () => {};
function cancel() { cancelled = true; cleanup(); currentChild?.kill('SIGINT'); }
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);
process.on('message', message => { if (message?.type === 'stop') cancel(); });
const prepared = await new Promise((resolve, reject) => {
  currentChild = spawn(process.execPath, [path.join(root, 'prepare.cjs')], { stdio: 'inherit', windowsHide: true });
  const deadline = setTimeout(() => currentChild.kill(), 120000);
  currentChild.once('error', reject);
  currentChild.once('close', code => { clearTimeout(deadline); resolve(code); });
});
if (cancelled || prepared !== 0) {
  process.exitCode = cancelled ? 130 : prepared || 1;
  if (process.connected) process.disconnect();
  return;
}
const session = JSON.parse(fs.readFileSync(path.join(root, '.local/session.json')));
const dir = path.join(root, 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}-${users}vu`);
fs.mkdirSync(dir, { recursive: true });
const startedAt = new Date().toISOString();
notify({ type: 'prepared', directory: path.basename(dir), startedAt, counts: session.counts });
const agents = new https.Agent({ keepAlive: true, maxSockets: users });
const requests = [];
const streams = { requested: users, opened: 0, connectedMessages: 0, active: 0, peakActive: 0,
  unexpectedDisconnects: 0, errors: 0, bytes: 0, events: 0, telemetryEvents: 0, telemetryAgeMs: [], handshakeMs: [], statusCodes: {}, samples: [] };
let stopping = false;
const eventLoop = monitorEventLoopDelay({ resolution: 20 }); eventLoop.enable();
const cpuStart = process.cpuUsage();
const initialTime = Date.now();
function connect() {
  const url = new URL(`${session.baseURL}/redis/stream`);
  session.deviceIds.forEach(id => url.searchParams.append('vehicleId', id));
  const start = Date.now();
  let wasOpen = false;
  const req = https.get(url, { agent: agents, headers: { Accept: 'text/event-stream', Origin: 'https://dev.routeeye.io' } }, res => {
    streams.statusCodes[res.statusCode] = (streams.statusCodes[res.statusCode] || 0) + 1;
    if (res.statusCode !== 200 || !res.headers['content-type']?.includes('text/event-stream')) {
      streams.errors++; res.resume(); return;
    }
    wasOpen = true; streams.opened++; streams.active++;
    streams.peakActive = Math.max(streams.peakActive, streams.active);
    streams.handshakeMs.push(Date.now() - start);
    let buffer = '', connected = false;
    res.setEncoding('utf8');
    res.on('data', chunk => {
      streams.bytes += Buffer.byteLength(chunk); buffer += chunk.replace(/\r\n/g, '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const text = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (!text) continue;
        streams.events++;
        try {
          const event = JSON.parse(text);
          if (event.type === 'connected') { if (!connected) streams.connectedMessages++; connected = true; }
          else if (event.type !== 'heartbeat' && event.type !== 'ping') {
            streams.telemetryEvents++;
            // Only use explicit source timestamps; arrival alone cannot establish GPS freshness.
            const timestamp = event.gpsTimestamp || event.gpsTime || event.recordedAt;
            const source = timestamp && Date.parse(timestamp);
            if (Number.isFinite(source) && streams.telemetryAgeMs.length < 100000) streams.telemetryAgeMs.push(Date.now() - source);
          }
        } catch { /* Keepalive comments/non-JSON events do not contain telemetry. */ }
      }
      if (buffer.length > 1024 * 1024) { streams.errors++; buffer = ''; }
    });
    res.on('close', () => { if (wasOpen) { streams.active--; wasOpen = false; } if (!stopping) streams.unexpectedDisconnects++; });
    res.on('error', () => { if (!stopping) streams.errors++; });
  });
  req.on('error', () => { if (!stopping) streams.errors++; });
  const timeout = setTimeout(() => { if (!wasOpen) req.destroy(new Error('SSE handshake timeout')); }, 15000);
  timeout.unref();
  requests.push(req);
}
for (let i = 0; i < users; i++) connect();
const child = spawn(k6, argumentsForRun({ cloud: cloudEnabled, directory: dir, script: path.join(root, 'dashboard.k6.js') }), {
  cwd: root, env: { ...process.env, ...(cloudEnabled ? { K6_NO_ARCHIVE_UPLOAD: 'true', ROUTEEYE_CLOUD: '1' } : {}), USERS: String(users), DURATION: `${seconds}s`, SUMMARY_FILE: path.join(dir, 'summary.json') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
currentChild = child;
const log = fs.createWriteStream(path.join(dir, 'k6.log'));
let outputTail = '';
function captureCloud(chunk) {
  if (!cloudEnabled || cloud.url) return;
  outputTail = (outputTail + chunk.toString().replace(/\x1b\[[0-9;]*m/g, '')).slice(-8192);
  const url = runURL(outputTail);
  if (url) { cloud.url = url; notify({ type: 'cloud', cloud }); }
}
child.stdout.on('data', chunk => { captureCloud(chunk); log.write(chunk); process.stdout.write(chunk); });
child.stderr.on('data', chunk => { captureCloud(chunk); log.write(chunk); process.stderr.write(chunk); });
let peakMemory = 0;
const k6ProcessSamples = [];
let sampling = false;
const timer = setInterval(() => {
  const memory = process.memoryUsage().rss; peakMemory = Math.max(peakMemory, memory);
  streams.samples.push({ elapsedSeconds: Math.round((Date.now() - initialTime) / 1000), active: streams.active, confirmed: streams.connectedMessages });
  console.log(JSON.stringify({ users, elapsedSeconds: Math.round((Date.now() - initialTime) / 1000), activeStreams: streams.active, confirmedStreams: streams.connectedMessages, streamErrors: streams.errors }));
  notify({ type: 'progress', elapsedSeconds: Math.round((Date.now() - initialTime) / 1000), activeStreams: streams.active, confirmedStreams: streams.connectedMessages, streamErrors: streams.errors });
  if (process.platform === 'win32' && child.pid && !sampling) {
    sampling = true;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue | Select-Object CPU,WorkingSet64,PeakWorkingSet64 | ConvertTo-Json -Compress`],
    { windowsHide: true, timeout: 10000 }, (error, stdout) => {
      sampling = false;
      if (!error && stdout.trim()) {
        try { k6ProcessSamples.push({ elapsedSeconds: (Date.now() - initialTime) / 1000, ...JSON.parse(stdout) }); } catch { /* Optional local sampler. */ }
      }
    });
  }
}, 15000);
function stop() { stopping = true; for (const req of requests) req.destroy(); agents.destroy(); }
cleanup = stop;
child.on('error', error => { console.error(error.message); stop(); clearInterval(timer); process.exitCode = 1; });
child.on('close', code => {
  const activeAtEnd = streams.active;
  stop(); clearInterval(timer); eventLoop.disable(); log.end();
  const result = { startedAt, finishedAt: new Date().toISOString(), users, requestedSeconds: seconds,
    organizationId: session.organizationId, counts: session.counts, devices: session.deviceIds.length,
    target: session.baseURL, authModel: 'one supplied account shared across independent virtual dashboard sessions',
    cloud, k6ExitCode: code, cancelled, modelVersion: 'parallel-dashboard-v2', streams: { ...streams, activeAtEnd },
    generator: { node: process.version, platform: process.platform, cpus: os.availableParallelism(), totalMemoryBytes: os.totalmem(),
      companionCpu: process.cpuUsage(cpuStart), companionPeakRssBytes: peakMemory, eventLoopP99Ms: eventLoop.percentile(99) / 1e6, k6ProcessSamples },
  };
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(result, null, 2));
  const ssePass = streams.opened === users && streams.connectedMessages === users && activeAtEnd === users && streams.errors === 0 && streams.unexpectedDisconnects === 0;
  console.log(JSON.stringify({ results: dir, k6ExitCode: code, ssePass, streams: { opened: streams.opened, activeAtEnd, connected: streams.connectedMessages, errors: streams.errors, unexpectedDisconnects: streams.unexpectedDisconnects } }));
  process.exitCode = code === 0 && ssePass ? 0 : 1;
  notify({ type: 'complete', directory: path.basename(dir), cancelled });
  if (process.connected) process.disconnect();
});
}
// Dashboard execution paused; original invocation retained for later restoration.
// main().catch(error => { console.error(error.message); process.exitCode = 1; if (process.connected) process.disconnect(); });
require('./dashboard-disabled.cjs');
