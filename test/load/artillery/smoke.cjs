// Runs real Artillery against a local HTTP fixture. No RouteEye requests or credentials.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { build } = require('./model.cjs');
async function main() {
  const dir = path.resolve(__dirname, '../.local/artillery-smoke'); fs.mkdirSync(dir, { recursive: true });
  const server = http.createServer((req, res) => {
    assert.equal(req.headers.authorization, 'Bearer offline-fixture');
    const p = new URL(req.url, 'http://localhost').pathname;
    const body = p.includes('directions') ? { directions: { fixture: [] } } : p.includes('counts') ? { total: 0 } : p.includes('latest') ? null : [];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const spec = build({ baseURL: 'https://dev-api.routeeye.io/api', deviceIds: ['fixture'] }, 1, 65);
    spec.config.target = `http://127.0.0.1:${server.address().port}`;
    spec.config.plugins.ensure = { conditions: [{ expression: 'vusers.completed == 1' }, { expression: 'routeeye.payload_valid == http.responses' }] };
    spec.scenarios[0].flow.pop();
    const processor = path.join(dir, 'processor.cjs');
    fs.writeFileSync(processor, `const p = require(${JSON.stringify(path.join(__dirname, 'processor.cjs'))}); module.exports = { ...p, startSession: async c => { c.vars.session = { token: 'offline-fixture', deviceIds: ['fixture'] }; c.vars.deadline = Date.now(); }, endSession: async () => {} };`);
    spec.config.processor = processor;
    fs.writeFileSync(path.join(dir, 'scenario.json'), JSON.stringify(spec));
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.resolve(__dirname, '../../../node_modules/artillery/bin/run'), 'run', '--output', path.join(dir, 'report.json'), path.join(dir, 'scenario.json')], { stdio: 'inherit', windowsHide: true, env: { ...process.env, ARTILLERY_DISABLE_TELEMETRY: 'true' } });
      child.once('error', reject); child.once('close', resolve);
    });
    assert.equal(code, 0);
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'report.json')));
    assert.equal(data.aggregate.counters['vusers.completed'], 1);
    assert.equal(data.aggregate.counters['http.requests'], 13);
    console.log('Offline Artillery HTTP fixture passed (13 requests). SSE needs the real dev run.');
  } finally { server.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
