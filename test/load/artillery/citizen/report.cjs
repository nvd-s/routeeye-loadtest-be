const fs = require('node:fs');
const path = require('node:path');
const { operations } = require('./model.cjs');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function report(directory) {
  const r = JSON.parse(fs.readFileSync(path.join(directory, 'run.json'))), a = JSON.parse(fs.readFileSync(path.join(directory, 'report.json'))).aggregate || {};
  const counters = a.counters || {}, summaries = a.summaries || {};
  const rows = operations.map(([name, method, url]) => {
    const skip = r.skipped.find(s => s.operation === name), metric = summaries[`citizen.${name}_ms`];
    return `<tr><td>${esc(name)}</td><td>${method.toUpperCase()} ${esc(url)}</td><td>${esc(counters[`citizen.endpoint_${name}_ok`] || 0)}</td><td>${esc(counters[`citizen.endpoint_${name}_bad`] || 0)}</td><td>${esc(metric?.p95 ?? 'No samples')}</td><td>${skip ? esc(skip.reason) : metric ? metric.p95 >= 1000 ? 'Measured; endpoint p95 exceeds 1 second' : 'Measured' : 'NOT REACHED / INCOMPLETE'}</td></tr>`;
  }).join('');
  const status = r.cancelled || !Number.isInteger(r.exitCode) ? 'INCOMPLETE' : r.exitCode === 0 ? 'PASSED SELECTED CHECKS' : 'FAILED CHECKS';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>RouteEye citizen API load report</title><style>body{font:16px system-ui;max-width:1400px;padding:24px;margin:24px auto;color:#173144}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}h1{color:#126d67}</style></head><body><h1>RouteEye citizen APIs — ${r.users} users</h1><p><strong>${status}</strong> · Requested ${r.seconds} seconds per session · ${esc(r.startedAt)} UTC</p><p>Distinct test citizens: ${r.accountIds.length}. Completed sessions: ${counters['vusers.completed'] || 0}. Requests: ${counters['http.requests'] || 0}. Validated responses: ${counters['citizen.valid'] || 0}. Invalid responses: ${counters['citizen.invalid'] || 0}.</p><p>This run uses new disposable accounts, no device push tokens, and writes only to those accounts and their test records. No account deletion. Created fixtures, uploads, complaints, notifications, and cancelled pickups are retained. Google sign-in is excluded unless genuine Google ID tokens were supplied. The test does not measure browser rendering, driver APIs, staff APIs, or Google authentication infrastructure.</p><p>p95 is total response time in milliseconds, measured through the complete response. Target: p95 &lt; 1000 ms, valid responses &gt; 99%, all users complete, and every selected operation is validated for every user. Missing operations are incomplete coverage, not passes.</p><table><tr><th>Operation</th><th>API</th><th>Valid</th><th>Invalid</th><th>Total p95 ms</th><th>Coverage</th></tr>${rows}</table></body></html>`;
  let audit;
  try { audit = JSON.parse(fs.readFileSync(path.join(directory, 'fixture-audit.json'))); } catch { /* Optional post-run fixture audit. */ }
  const details = `<p><strong>Aggregate total-response p95: ${esc(summaries['citizen.total_ms']?.p95 ?? 'No samples')} ms.</strong> This is a pooled measurement; individual endpoints may exceed 1 second despite an aggregate pass. See flagged rows below. Cloud recording: ${r.recordedToCloud ? 'enabled' : 'not enabled for this run'}.</p><p>The uploads use a 68-byte PNG fixture, and the new citizens have small histories in one ward. This run does not prove large-photo performance or capacity with large datasets.</p>${audit ? `<p>Post-run fixture audit: ${audit.testAccountsIntact} test accounts intact; ${audit.cancelledOwnPickups} owned pickups cancelled; ${audit.ownComplaints} owned complaints; ${audit.uploadedPhotoReferences} upload references retained. Ownership/state check: ${audit.ownershipAndStatePass ? 'passed' : 'failed'}.</p>` : ''}`;
  const latencyRule = r.latencyScope === 'per-operation-and-aggregate'
    ? '<p><strong>Revised check:</strong> every selected operation must independently have p95 below 1 second, in addition to the pooled latency and functional checks. A slow operation fails the run even when pooled p95 passes. Semantic checks also verify saved fields, ticket versions, comments, and photo ownership.</p>'
    : '<p>This historical run used pooled latency and structural response checks. It predates the stronger per-operation latency and saved-state checks.</p>';
  fs.writeFileSync(path.join(directory, 'report.html'), html.replace('<table>', `${details}${latencyRule}<table>`));
  return { run: r, counters, summaries };
}
module.exports = { report };
if (require.main === module) {
  try {
    const results = path.resolve(__dirname, '../../results');
    const latest = fs.readdirSync(results).filter(name => /^\d{4}-.*-\d+vu-citizen$/.test(name) && fs.existsSync(path.join(results, name, 'report.json'))).sort().at(-1);
    const directory = process.argv[2] ? path.resolve(process.argv[2]) : latest ? path.join(results, latest) : null;
    if (!directory) throw new Error('No citizen results found. Run npm run load:citizen first.');
    report(directory); console.log(path.join(directory, 'report.html'));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
