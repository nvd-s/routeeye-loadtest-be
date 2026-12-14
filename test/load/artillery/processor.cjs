const fs = require('node:fs');
const https = require('node:https');
const session = () => JSON.parse(fs.readFileSync(process.env.ROUTEEYE_SESSION_FILE, 'utf8'));
const wait = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
function valid(name, body, deviceIds) {
  if (['vehicles', 'routes', 'stops', 'recent_alerts'].includes(name)) return Array.isArray(body) || Array.isArray(body?.[name]);
  if (name === 'alert_counts') return Number.isFinite(body?.total);
  if (name === 'directions') return body?.directions && typeof body.directions === 'object' && !Array.isArray(body.directions) && deviceIds.every(id => Object.hasOwn(body.directions, id));
  if (name === 'latest_location') return body === null || Boolean(body && body.latitude != null && body.longitude != null && Number.isFinite(Number(body.latitude)) && Number.isFinite(Number(body.longitude)));
  return body?.success !== false && (Array.isArray(body) || ['data', 'reportData', 'rows', 'sections'].some(key => Array.isArray(body?.[key])));
}
async function startSession(context, events) {
  const s = session();
  context.vars.session = s;
  context.vars.startedAt = Date.now();
  context.vars.deadline = Date.now() + Number(process.env.ROUTEEYE_HOLD_SECONDS) * 1000;
  events.emit('counter', 'routeeye.sessions_started', 1);
  const url = new URL(`${s.baseURL}/redis/stream`);
  for (const id of s.deviceIds) url.searchParams.append('vehicleId', id);
  const state = context.vars.stream = { confirmed: false, active: false, stopping: false, failed: false };
  const fail = () => { if (!state.stopping) { state.failed = true; events.emit('counter', 'routeeye.sse_errors', 1); } };
  const req = https.get(url, { headers: { Accept: 'text/event-stream', Origin: 'https://dev.routeeye.io' } }, res => {
    if (res.statusCode !== 200 || !res.headers['content-type']?.includes('text/event-stream')) { fail(); res.destroy(); return; }
    state.active = true;
    let buffer = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      buffer += chunk;
      buffer = buffer.replace(/\r\n/g, '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        try {
          const event = JSON.parse(data);
          if (event.type === 'connected' && !state.confirmed) { state.confirmed = true; clearTimeout(state.timeout); events.emit('counter', 'routeeye.sse_confirmed', 1); }
          events.emit('counter', 'routeeye.sse_events', 1);
        } catch { /* Non-JSON keepalives do not establish GPS delivery. */ }
      }
      if (buffer.length > 1024 * 1024) { fail(); req.destroy(); }
    });
    res.on('close', () => { state.active = false; fail(); });
    res.on('error', fail);
  });
  state.req = req;
  req.on('error', fail);
  state.timeout = setTimeout(() => { if (!state.confirmed) { fail(); req.destroy(); } }, 15000);
}
async function endSession(context, events) {
  const state = context.vars.stream;
  if (state?.confirmed && state.active && !state.failed) events.emit('counter', 'routeeye.sse_held', 1);
  if (state) { state.stopping = true; clearTimeout(state.timeout); state.req.destroy(); }
}
function authorize(params, context, events, next) {
  params.headers = { ...params.headers, Authorization: `Bearer ${context.vars.session.token}`, Origin: 'https://dev.routeeye.io', Accept: 'application/json' };
  params.followRedirect = false;
  next();
}
function validate(params, response, context, events, next) {
  const latency = response.timings?.phases?.total;
  if (Number.isFinite(latency)) events.emit('histogram', /runtime|trip|overspeed|deviation/.test(params.name) ? 'routeeye.report_ms' : 'routeeye.read_ms', latency);
  let ok = false;
  try { ok = response.statusCode === 200 && valid(params.name, JSON.parse(response.body), context.vars.session.deviceIds); } catch { /* Record invalid JSON. */ }
  events.emit('counter', ok ? 'routeeye.payload_valid' : 'routeeye.payload_invalid', 1);
  next();
}
async function cycleStart(context) { context.vars.cycleAt = Date.now(); }
async function cycleEnd(context, events) { events.emit('histogram', 'routeeye.cycle_ms', Date.now() - context.vars.cycleAt); }
async function waitForNextCycle(context) { await wait(Math.min(context.vars.cycleAt + 60000, context.vars.deadline) - Date.now()); }
module.exports = { startSession, endSession, authorize, validate, cycleStart, cycleEnd, waitForNextCycle, valid };
