const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');
const { argumentsForRun, runURL } = require('./cloud.cjs');

test('local output remains available alongside cloud reporting', () => {
  const args = argumentsForRun({ cloud: true, directory: 'results/demo', script: 'dashboard.k6.js' });
  assert.deepEqual(args, ['run', '--out', 'cloud', '--out', 'json=results/demo/metrics.ndjson', 'dashboard.k6.js']);
  assert(!argumentsForRun({ cloud: false, directory: 'results/demo', script: 'dashboard.k6.js' }).includes('cloud'));
  const source = fs.readFileSync(path.join(__dirname, 'run.cjs'), 'utf8');
  assert(source.includes("K6_NO_ARCHIVE_UPLOAD: 'true'"));
});

test('only Grafana result links are recognized', () => {
  for (const url of ['https://demo.grafana.net/a/k6-app/runs/123', 'https://app.k6.io/runs/123']) {
    assert.equal(runURL(`output: cloud (${url})`), url);
  }
  for (const url of ['https://evil.example/a/k6-app/runs/123', 'https://demo.grafana.net.evil.example/a/k6-app/runs/123', 'javascript:alert(1)', 'https://grafana.com/docs']) assert.equal(runURL(url), null);
});

test('real k6 compiles cloud workload and required metric tags without API traffic', () => {
  const k6 = process.env.K6_BIN || path.resolve(__dirname, '../../../.tools/k6/k6-v2.4.0-windows-amd64/k6.exe');
  assert(fs.existsSync(k6), 'Set K6_BIN to run the compiler check');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'routeeye-cloud-'));
  try {
    fs.mkdirSync(path.join(temp, '.local'));
    fs.copyFileSync(path.join(__dirname, 'dashboard.k6.js'), path.join(temp, 'dashboard.k6.js'));
    fs.writeFileSync(path.join(temp, '.local/session.json'), JSON.stringify({ baseURL: 'https://dev-api.routeeye.io/api', token: 'offline-fixture', deviceIds: [] }));
    const result = spawnSync(k6, ['inspect', '--include-system-env-vars', path.join(temp, 'dashboard.k6.js')], { encoding: 'utf8', windowsHide: true,
      env: { ...process.env, ROUTEEYE_CLOUD: '1', USERS: '1', DURATION: '125s' } });
    assert.equal(result.status, 0, result.stderr);
    const options = JSON.parse(result.stdout);
    for (const tag of ['name', 'method', 'status', 'error', 'check', 'group']) assert(options.systemTags.includes(tag));
    assert(!options.systemTags.includes('url'));
    assert.equal(options.cloud.name, process.env.K6_CLOUD_NAME || 'RouteEye dev dashboard');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test('console serves cloud controls without exposing configuration files', async () => {
  const port = 18000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, [path.join(__dirname, 'ui/server.cjs')], { env: { ...process.env, LOAD_UI_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Console did not start')), 10000);
      child.once('error', reject);
      child.stdout.once('data', () => { clearTimeout(timeout); resolve(); });
    });
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(base).then(r => r.text());
    assert(page.includes('id="cloud"'));
    assert(page.includes('id="cloud-link"'));
    assert.equal((await fetch(`${base}/.local/session.json`)).status, 404);
    assert.equal((await fetch(`${base}/cloud.cjs`)).status, 404);
    const state = await fetch(`${base}/api/state`).then(r => r.json());
    assert(!JSON.stringify(state).includes('K6_CLOUD_TOKEN'));
  } finally { child.kill(); }
});
