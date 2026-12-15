const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { build } = require('./model.cjs');
const root = path.resolve(__dirname, '..');
const record = process.argv.includes('--record');
const users = Number(process.argv[2] || 50), seconds = Number(process.argv[3] || 125);
build({ baseURL: 'https://dev-api.routeeye.io/api', deviceIds: [] }, users, seconds);
const cli = path.resolve(root, '../../node_modules/artillery/bin/run');
const lock = path.join(root, '.local/active-run.json');
let child, cancelled = false, ownsLock = false;
function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    child = spawn(file, args, { windowsHide: true, stdio: 'inherit', ...options });
    child.once('error', reject); child.once('close', code => resolve(code));
  });
}
process.on('SIGINT', () => { cancelled = true; child?.kill('SIGINT'); });
process.on('SIGTERM', () => { cancelled = true; child?.kill('SIGTERM'); });
process.on('exit', () => { if (ownsLock) { try { fs.unlinkSync(lock); } catch {} } });
async function main() {
  if (record && !process.env.ARTILLERY_CLOUD_API_KEY) throw new Error('Set ARTILLERY_CLOUD_API_KEY in this terminal before recording to Artillery Cloud.');
  if (!fs.existsSync(cli)) throw new Error('Run npm install first');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  if (fs.existsSync(lock)) {
    const previous = JSON.parse(fs.readFileSync(lock));
    try { process.kill(previous.pid, 0); throw new Error('Another load test is active'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; fs.unlinkSync(lock); }
  }
  const fd = fs.openSync(lock, 'wx'); ownsLock = true;
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, engine: 'artillery', startedAt: new Date().toISOString() })); fs.closeSync(fd);
  const prepared = await run(process.execPath, [path.join(root, 'prepare.cjs')]);
  if (prepared !== 0 || cancelled) throw new Error('Authentication/inventory preparation did not complete');
  const sessionFile = path.join(root, '.local/session.json');
  const session = JSON.parse(fs.readFileSync(sessionFile));
  const directory = path.join(root, 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}-${users}vu-artillery`);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'scenario.json'), JSON.stringify(build(session, users, seconds), null, 2));
  console.log(`Artillery: ${users} users, ${seconds}s per session. Results: ${directory}`);
  const log = fs.createWriteStream(path.join(directory, 'artillery.log'));
  const startedAt = new Date().toISOString();
  const promise = run(process.execPath, [cli, 'run', ...(record ? ['--record', '--name', 'RouteEye dashboard 50-user test'] : []), '--output', path.join(directory, 'report.json'), path.join(directory, 'scenario.json')], {
    cwd: path.resolve(root, '../..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ARTILLERY_DISABLE_TELEMETRY: 'true', ROUTEEYE_SESSION_FILE: sessionFile, ROUTEEYE_HOLD_SECONDS: String(seconds) },
  });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log.write(chunk); process.stdout.write(chunk); });
  const deadline = setTimeout(() => { cancelled = true; child.kill(); }, (seconds + 180) * 1000);
  let code;
  try { code = await promise; } finally { clearTimeout(deadline); log.end(); }
  fs.writeFileSync(path.join(directory, 'run.json'), JSON.stringify({ engine: 'artillery', users, seconds, startedAt, finishedAt: new Date().toISOString(), cancelled, exitCode: code, counts: session.counts, sharedAccount: true }, null, 2));
  if (fs.existsSync(path.join(directory, 'report.json'))) {
    const { report } = require('./report.cjs'); report(directory);
  }
  console.log(`Saved results: ${directory}`);
  process.exitCode = cancelled ? 130 : Number.isInteger(code) ? code : 1;
}
// Dashboard execution paused; original invocation retained for later restoration.
// main().catch(error => { console.error(error.message); process.exitCode = 1; });
require('../dashboard-disabled.cjs');
