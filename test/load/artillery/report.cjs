const fs = require('node:fs');
const path = require('node:path');
const esc = value => String(value ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function report(directory) {
  const data = JSON.parse(fs.readFileSync(path.join(directory, 'report.json')));
  const run = JSON.parse(fs.readFileSync(path.join(directory, 'run.json')));
  const a = data.aggregate || {}, counters = a.counters || {}, summaries = a.summaries || {};
  const rows = Object.entries(summaries).filter(([name]) => /response_time|routeeye\./.test(name)).map(([name, s]) => `<tr><td>${esc(name)}</td><td>${esc(s.median)}</td><td>${esc(s.p95)}</td><td>${esc(s.p99)}</td><td>${esc(s.max)}</td></tr>`).join('');
  const complete = Number.isInteger(run.exitCode) && Boolean(data.aggregate);
  const status = run.cancelled || !complete ? 'STOPPED / INCOMPLETE' : run.exitCode === 0 ? 'PASSED' : 'FAILED';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>RouteEye — 50-user Artillery report</title><style>body{font:16px system-ui;max-width:1100px;margin:40px auto;padding:24px;color:#172d40;background:#f5f8fb}h1{color:#126d67}table{border-collapse:collapse;width:100%;background:white}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}pre{white-space:pre-wrap;background:white;padding:20px}</style></head><body><h1>RouteEye dashboard load test</h1><p>${esc(run.users)} virtual users · ${esc(run.seconds)} seconds per session · Artillery · <strong>${status}</strong></p><p>Started: ${esc(run.startedAt)} (UTC). Dev API only; one account shared by all sessions. Users arrive within one second and are not replaced if a scenario fails. This measures APIs and live SSE connections, not browser rendering.</p><h2>Results</h2><p>Sessions created: ${esc(counters['vusers.created'])} · Completed: ${esc(counters['vusers.completed'])} · HTTP requests: ${esc(counters['http.requests'])} · HTTP 200: ${esc(counters['http.codes.200'])} · SSE confirmed: ${esc(counters['routeeye.sse_confirmed'] || 0)} · SSE held: ${esc(counters['routeeye.sse_held'] || 0)}</p><p>Latency values below are milliseconds. Built-in HTTP response_time measures time to first byte; custom read/report metrics measure total response time. Missing values mean no samples.</p><table><tr><th>Metric</th><th>Median</th><th>p95</th><th>p99</th><th>Maximum</th></tr>${rows}</table><h2>Counters</h2><pre>${esc(JSON.stringify(counters, null, 2))}</pre><p>Targets: reads p95 &lt; 1s, reports p95 &lt; 5s, dashboard cycle p95 &lt; 8s, valid responses &gt; 99%, HTTP 200 rate &gt; 99%, and every session completes with its SSE connection held. Read/report targets are category aggregates. This run does not establish root causes or maximum supported capacity. Scripts and raw results may contain organization/device identifiers; this HTML includes aggregate measurements only.</p></body></html>`;
  fs.writeFileSync(path.join(directory, 'report.html'), html.replace('50-user Artillery report', `${esc(run.users)}-user Artillery report`));
}
module.exports = { report };
if (require.main === module) {
  try {
    const results = path.resolve(__dirname, '../results');
    const latest = fs.existsSync(results) && fs.readdirSync(results).filter(name => /^\d{4}-.*-\d+vu-artillery$/.test(name)
      && fs.existsSync(path.join(results, name, 'report.json')) && fs.existsSync(path.join(results, name, 'run.json'))).sort().at(-1);
    const directory = process.argv[2] ? path.resolve(process.argv[2]) : latest ? path.join(results, latest) : null;
    if (!directory) throw new Error('No completed Artillery results found. Run npm run load:artillery first.');
    report(directory);
    console.log(`Open this file in your browser: ${path.join(directory, 'report.html')}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
