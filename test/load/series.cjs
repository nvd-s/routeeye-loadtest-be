const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const results = path.join(__dirname, 'results');
const stages = [[25, 65], [50, 65], [100, 65], [200, 305], [1, 65]];
let child;
let interrupted = false;
process.on('SIGINT', () => { interrupted = true; child?.kill('SIGINT'); });
async function run(file, args = []) {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, [path.join(__dirname, file), ...args.map(String)], { stdio: 'inherit' });
    child.once('error', reject); child.once('close', resolve);
  });
}
async function main() {
  const codes = [];
  for (const [users, seconds] of stages) {
    const before = new Set(fs.readdirSync(results));
    console.log(`Starting ${users} concurrent dashboard sessions for ${seconds}s`);
    const code = await run('run.cjs', [users, seconds]);
    if (interrupted) throw new Error('Test series interrupted; no further stages will run');
    const created = fs.readdirSync(results).filter(name => !before.has(name) && fs.existsSync(path.join(results, name, 'run.json')));
    if (created.length !== 1) throw new Error(`Stage ${users} did not produce a completed run; stopping rather than testing without valid authentication/results`);
    codes.push({ users, seconds, code, directory: created[0], recovery: users === 1 });
    fs.writeFileSync(path.join(results, 'series.json'), JSON.stringify(codes, null, 2));
    // Failed performance thresholds are capacity findings; continue through the authorized 200-user target.
  }
  if (await run('analyze.cjs') !== 0) throw new Error('Result analysis failed');
  if (await run('verify-results.cjs') !== 0) throw new Error('Result integrity verification failed');
  if (await run('build-report.cjs') !== 0) throw new Error('Report generation failed');
  process.exitCode = codes.some(stage => stage.code !== 0) ? 1 : 0;
}
// Dashboard execution paused; original invocation retained for later restoration.
// main().catch(error => { console.error(error.message); process.exitCode = 1; });
require('./dashboard-disabled.cjs');
