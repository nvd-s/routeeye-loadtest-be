const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { report } = require('./report.cjs');
test('report handles failure and incomplete results and escapes metric labels', () => {
  const root = path.resolve(__dirname, '../.local/report-tests');
  fs.mkdirSync(root, { recursive: true });
  for (const [name, exitCode, expected] of [['failed', 1, 'FAILED'], ['incomplete', null, 'STOPPED / INCOMPLETE']]) {
    const directory = path.join(root, name); fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify({ aggregate: { counters: {}, summaries: { '<script>': { p95: 1 }, 'http.response_time<script>': { p95: 2 } } } }));
    fs.writeFileSync(path.join(directory, 'run.json'), JSON.stringify({ users: 10, seconds: 125, exitCode }));
    report(directory);
    const html = fs.readFileSync(path.join(directory, 'report.html'), 'utf8');
    assert(html.includes(`<strong>${expected}</strong>`));
    assert(html.includes('10-user Artillery report'));
    assert(!html.includes('<script>'));
    assert(html.includes('&lt;script&gt;'));
  }
});
