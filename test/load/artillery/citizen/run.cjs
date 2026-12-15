const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { build, operations, reads } = require('./model.cjs');
const root = path.resolve(__dirname, '../..');
const users = Number(process.argv[2] || 50), seconds = Number(process.argv[3] || 125);
const full = !process.argv.includes('--reads'), record = process.argv.includes('--record');
const fixtures = process.env.CITIZEN_FIXTURES_FILE || path.join(root, '.local/citizen-fixtures.json');
let child, cancelled = false, ownsLock = false;
const lock = path.join(root, '.local/active-run.json');
process.on('SIGINT', () => { cancelled = true; child?.kill('SIGINT'); });
process.on('SIGTERM', () => { cancelled = true; child?.kill('SIGTERM'); });
process.on('exit', () => { if (ownsLock) { try { if (JSON.parse(fs.readFileSync(lock)).pid === process.pid) fs.unlinkSync(lock); } catch {} } });
async function main() {
  build({ users, seconds });
  if (record && !process.env.ARTILLERY_CLOUD_API_KEY) throw new Error('Set ARTILLERY_CLOUD_API_KEY in this terminal to record to cloud');
  if (!fs.existsSync(fixtures)) throw new Error('Provision new test accounts with npm run load:citizen:seed first');
  const config = JSON.parse(fs.readFileSync(fixtures));
  if (!Array.isArray(config.accounts) || config.accounts.length < users) throw new Error(`Need ${users} distinct citizen fixtures`);
  const accounts = config.accounts.slice(0, users), ids = new Set();
  for (const row of accounts) {
    if (!row.token || !row.disposable || !Number.isInteger(row.citizenId) || ids.has(row.citizenId)) throw new Error('Only distinct disposable test citizens are permitted');
    ids.add(row.citizenId);
    if (full && (!row.mapStop || !row.notificationId)) throw new Error('Each fixture needs a mapped-area address and its own test notification');
    if (!full && (!row.pickupId || !row.complaintId)) throw new Error('Read mode requires existing test-owned pickupId and complaintId in each fixture');
  }
  if (fs.existsSync(lock)) {
    const prior = JSON.parse(fs.readFileSync(lock));
    try { process.kill(prior.pid, 0); throw new Error('Another load test is active'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; fs.unlinkSync(lock); }
  }
  const fd = fs.openSync(lock, 'wx'); ownsLock = true;
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, engine: 'artillery-citizen', startedAt: new Date().toISOString() })); fs.closeSync(fd);
  // Validate genuine citizen authentication and account identity before any measured writes.
  for (const row of accounts) {
    const response = await fetch('https://dev-api.routeeye.io/api/citizen/me', { headers: { Authorization: `Bearer ${row.token}` }, redirect: 'error', signal: AbortSignal.timeout(30000) });
    const b = await response.json();
    if (response.status !== 200 || b.id !== row.citizenId || !String(b.email).endsWith('@example.invalid') || !String(b.firstName).startsWith('LoadTest')) throw new Error('A fixture failed test-account identity preflight; no measured writes started');
  }
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${users}vu-citizen`;
  const directory = path.join(root, 'results', id); fs.mkdirSync(directory, { recursive: true });
  fs.mkdirSync(path.join(directory, 'claims'));
  const photo = path.join(directory, 'fixture.png');
  fs.writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5l8AAAAASUVORK5CYII=', 'base64'));
  const googleLogin = full && accounts.every(row => row.googleIdToken);
  const spec = build({ users, seconds, full, googleLogin, photo });
  fs.writeFileSync(path.join(directory, 'scenario.json'), JSON.stringify(spec, null, 2));
  const metadata = { suite: 'citizen', validationVersion: 'citizen-v2-semantic-endpoint', latencyScope: 'per-operation-and-aggregate', users, seconds, full, recordedToCloud: record, startedAt: new Date().toISOString(),
    fixtureRunId: config.runId, accountIds: [...ids], skipped: [
      { operation: 'delete_account', reason: 'Explicit user instruction: no deletion' },
      ...(!googleLogin ? [{ operation: 'login', reason: 'Pre-provisioned server-signed test citizen tokens; genuine Google sign-in identities not available. Google login is not load-tested.' }] : []),
      ...(!full ? operations.filter(([name]) => !reads.has(name) && !['delete_account', 'login'].includes(name)).map(([operation]) => ({ operation, reason: 'Read-only run' })) : []),
    ] };
  fs.writeFileSync(path.join(directory, 'run.json'), JSON.stringify(metadata, null, 2));
  console.log(`Citizen Artillery test: ${users} distinct test accounts; ${full ? 'read/write lifecycle' : 'reads'}; ${seconds}s per session. ${directory}`);
  const log = fs.createWriteStream(path.join(directory, 'artillery.log'));
  const cli = path.resolve(root, '../../node_modules/artillery/bin/run');
  const code = await new Promise((resolve, reject) => {
    child = spawn(process.execPath, [cli, 'run', ...(record ? ['--record', '--name', 'RouteEye citizen API lifecycle'] : []), '--output', path.join(directory, 'report.json'), path.join(directory, 'scenario.json')], {
      cwd: path.resolve(root, '../..'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, DEBUG: '', ARTILLERY_DISABLE_TELEMETRY: 'true', CITIZEN_FIXTURES_FILE: fixtures, CITIZEN_CLAIMS_DIR: path.join(directory, 'claims'), CITIZEN_SECONDS: String(seconds), CITIZEN_RUN_ID: crypto.randomUUID() },
    });
    const timeout = setTimeout(() => { cancelled = true; child.kill(); }, (seconds + 180) * 1000);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log.write(chunk); process.stdout.write(chunk); });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('close', code => { clearTimeout(timeout); resolve(code); });
  });
  await new Promise(resolve => log.end(resolve));
  Object.assign(metadata, { finishedAt: new Date().toISOString(), exitCode: code, cancelled });
  fs.writeFileSync(path.join(directory, 'run.json'), JSON.stringify(metadata, null, 2));
  if (fs.existsSync(path.join(directory, 'report.json'))) require('./report.cjs').report(directory);
  console.log(`Citizen report: ${path.join(directory, 'report.html')}`);
  process.exitCode = cancelled ? 130 : Number.isInteger(code) ? code : 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
