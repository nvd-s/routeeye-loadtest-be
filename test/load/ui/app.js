const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const time = n => n == null ? '—' : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(2)} s`;
const percent = n => `${((n || 0) * 100).toFixed(2)}%`;
const duration = n => `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, '0')}s`;
let state, selected = null, detail = null, following = false, pollBusy = false, detailLoading = null, lastActive = null;
function notice(message) { $('notice').textContent = message || ''; $('notice').hidden = !message; }
function badge(status) { return `<span class="badge ${esc(status)}">${esc(status.toUpperCase())}</span>`; }
function setUsers(n) {
  $('users').value = n; $('users-range').value = n;
  document.querySelectorAll('[data-users]').forEach(button => button.classList.toggle('chosen', Number(button.dataset.users) === Number(n)));
}
$('users').addEventListener('input', () => setUsers($('users').value));
$('users-range').addEventListener('input', () => setUsers($('users-range').value));
$('presets').addEventListener('click', e => { if (e.target.dataset.users) setUsers(e.target.dataset.users); });
$('seconds').addEventListener('input', () => { $('duration-note').textContent = `${duration(Number($('seconds').value))} hold + up to 35s to finish requests`; });
async function control(action, data = {}) {
  const res = await fetch(`/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Load-Control': state.token }, body: JSON.stringify(data) });
  const body = await res.json(); if (!res.ok) throw new Error(body.error || 'Request failed'); return body;
}
$('run-form').addEventListener('submit', async e => {
  e.preventDefault(); $('start').disabled = true; notice('');
  try { await control('start', { users: Number($('users').value), seconds: Number($('seconds').value), cloud: $('cloud').checked }); following = true; selected = null; detail = null; await poll(); }
  catch (error) { notice(error.message); $('start').disabled = false; }
});
$('stop').addEventListener('click', async () => {
  $('stop').disabled = true;
  try { await control('stop'); await poll(); } catch (error) { notice(error.message); }
});
$('chart-metric').addEventListener('change', render);
$('history').addEventListener('click', async e => {
  const button = e.target.closest('[data-run]'); if (!button) return;
  selected = button.dataset.run; following = false; detail = null; render(); await loadDetail(selected);
});
async function loadDetail(id) {
  if (!id || detailLoading === id) return;
  detailLoading = id;
  try {
    const res = await fetch(`/api/run?id=${encodeURIComponent(id)}`);
    const body = await res.json(); if (!res.ok) throw new Error(body.error);
    if (selected === id && !following) detail = body;
  } catch (error) { notice(error.message); }
  finally { detailLoading = null; render(); }
}
function lineChart(points, { label, xLabel = 'Elapsed seconds', yFormat = n => String(Math.round(n)), color = '#5479dc', gap = Infinity } = {}) {
  const finite = points.filter(p => Number.isFinite(p.y) && Number.isFinite(p.x));
  if (!finite.length) return '<p class="empty-chart">Measurements will appear here once requests finish.</p>';
  const w = 440, h = 205, left = 48, top = 14, right = 15, bottom = 36;
  const maxX = Math.max(10, ...finite.map(p => p.x)), maxY = Math.max(.01, ...finite.map(p => p.y)) * 1.15;
  const x = n => left + n / maxX * (w - left - right), y = n => h - bottom - n / maxY * (h - top - bottom);
  const grid = [0, .25, .5, .75, 1].map(f => `<line x1="${left}" y1="${y(f * maxY)}" x2="${w - right}" y2="${y(f * maxY)}" stroke="#edf0f4"/><text x="${left - 8}" y="${y(f * maxY) + 3}" text-anchor="end">${esc(yFormat(f * maxY))}</text><text x="${x(f * maxX)}" y="${h - bottom + 17}" text-anchor="middle">${Math.round(f * maxX)}</text>`).join('');
  const path = finite.map((p, i) => `${i && p.x - finite[i - 1].x <= gap ? 'L' : 'M'}${x(p.x)},${y(p.y)}`).join(' ');
  const dots = finite.map(p => `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="${p.selected ? 6 : 3.5}" fill="${p.selected ? '#12785d' : color}" stroke="white" stroke-width="2"><title>${esc(p.tooltip || `${p.x}: ${yFormat(p.y)}`)}</title></circle>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${grid}<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>${dots}<text x="${(w + left) / 2}" y="${h - 1}" text-anchor="middle">${esc(xLabel)}</text></svg>`;
}
function render() {
  if (!state) return;
  const a = state.active;
  const observingActive = following && a;
  const saved = detail || state.history.find(r => r.id === selected);
  const run = observingActive ? a : saved;
  const metrics = observingActive ? a.live : detail?.live;
  const status = run?.status || 'neutral';
  const cloudLink = $('cloud-link');
  cloudLink.hidden = !run?.cloud?.url;
  if (run?.cloud?.url) cloudLink.href = run.cloud.url;
  else cloudLink.removeAttribute('href');
  $('controls').disabled = state.busy;
  $('start').disabled = state.busy || !state.config.credentialsReady || !state.config.k6Ready;
  $('stop').disabled = !a || !['preparing', 'running'].includes(a.status);
  $('status').className = `badge ${status}`; $('status').textContent = status === 'neutral' ? 'READY' : status.toUpperCase();
  $('run-title').textContent = run ? `${run.users} concurrent ${run.users === 1 ? 'session' : 'sessions'} · ${duration(run.seconds)} hold` : 'Ready for your first test';
  $('run-subtitle').textContent = run ? observingActive ? a.error || (a.status === 'preparing' ? 'Authenticating and reading the fleet inventory…' : 'Live measurements from the dev dashboard workload.') : new Date(run.startedAt).toLocaleString() + ' · Saved result' : 'Configure the user count and duration, then start a run.';
  if (run?.counts) $('run-subtitle').textContent += ` · ${run.counts.vehicles} vehicles / ${run.counts.routes} routes / ${run.counts.stops} stops · one account`;
  const p95 = metrics?.p95 ?? run?.p95, failure = metrics?.failureRate ?? run?.failureRate, count = metrics?.requests ?? run?.requests;
  $('p95').textContent = time(p95); $('failure').textContent = run && count != null ? percent(failure) : '—';
  $('failure').classList.toggle('bad', failure >= .01);
  $('cycle').textContent = time(metrics?.cycleP95 ?? run?.cycleP95);
  $('cycle').classList.toggle('bad', (metrics?.cycleP95 ?? run?.cycleP95) >= 8000);
  $('request-count').textContent = count == null ? 'Waiting for requests' : `${count.toLocaleString()} completed requests`;
  $('streams').textContent = run ? `${run.activeStreams || 0} / ${run.users}` : '—';
  $('stream-note').textContent = run ? status === 'stopped' ? 'Connections closed by Stop' : `${run.streamErrors || 0} connection errors · ${observingActive ? 'sampled every 15s' : 'held at end of run'}` : 'One stream per requested session';
  const elapsed = observingActive && a.startedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(a.startedAt)) / 1000)) : 0;
  $('progress').value = observingActive && a.child !== null && ['running', 'stopping'].includes(a.status) ? Math.min(100, elapsed / a.seconds * 100) : status === 'preparing' || !run ? 0 : 100;
  if (status === 'stopped' && run?.startedAt) $('progress').value = Math.min(100, (Date.parse(run.finishedAt || new Date().toISOString()) - Date.parse(run.startedAt)) / 1000 / run.seconds * 100);
  $('progress-label').textContent = observingActive && ['running', 'stopping'].includes(a.status) ? elapsed > a.seconds ? 'Finishing in-flight requests…' : `${duration(elapsed)} / ${duration(a.seconds)}` : status === 'preparing' ? 'Preparing run…' : run ? status === 'stopped' ? 'Stopped · partial measurements' : 'Run complete' : 'Ready when you are';
  const metric = $('chart-metric').value;
  const timeline = metrics?.timeline || [];
  const format = metric === 'p95' ? n => `${(n / 1000).toFixed(1)}s` : metric === 'failureRate' ? n => `${(n * 100).toFixed(0)}%` : n => n.toFixed(0);
  $('timeline').innerHTML = detailLoading && !observingActive && !detail ? '<p class="empty-chart">Reading saved measurements…</p>' : lineChart(timeline.map(p => ({ x: p.seconds, y: p[metric] })), { label: `${metric} over time in five-second windows`, yFormat: format, color: metric === 'failureRate' ? '#cf7184' : '#5479dc', gap: 5 });
  const latest = new Map();
  for (const r of state.history) if (['passed', 'failed'].includes(r.status) && !latest.has(r.users)) latest.set(r.users, r);
  $('comparison').innerHTML = lineChart([...latest.values()].sort((a, b) => a.users - b.users).map(r => ({ x: r.users, y: r.p95, selected: r.id === selected, tooltip: `${r.users} users · p95 ${time(r.p95)} · ${r.status}` })), { label: 'API p95 latency versus concurrent users', xLabel: 'Concurrent users', yFormat: n => `${(n / 1000).toFixed(0)}s` });
  const endpoints = metrics?.endpoints || run?.endpoints || [];
  $('endpoints').innerHTML = endpoints.length ? [...endpoints].sort((a, b) => b.p95 - a.p95).map(e => {
    const pass = e.p95 < e.target, width = Math.min(80, e.p95 / Math.max(30000, e.target) * 80);
    return `<tr><td>${esc(e.name.replaceAll('_', ' '))}</td><td><div class="endpoint-time"><svg viewBox="0 0 80 5" aria-hidden="true"><rect width="80" height="5" rx="2" fill="#f0f3f5"/><rect width="${width}" height="5" rx="2" fill="${pass ? '#7bb69f' : '#de9ca8'}"/></svg>${time(e.p95)}</div></td><td>${time(e.target)}</td><td>${badge(pass ? 'passed' : 'failed')}</td></tr>`;
  }).join('') : '<tr><td colspan="4">Endpoint measurements appear as requests complete.</td></tr>';
  $('history-count').textContent = `${state.history.length} saved runs`;
  $('history').innerHTML = state.history.map(r => `<tr class="${r.id === selected && !following ? 'selected' : ''}"><td>${esc(new Date(r.startedAt).toLocaleString())}</td><td>${r.users}</td><td>${duration(r.seconds)}</td><td>${time(r.p95)}</td><td>${percent(r.failureRate)}</td><td>${badge(r.status)}</td><td><button class="view-button" data-run="${esc(r.id)}" aria-label="View ${r.users}-user run from ${esc(new Date(r.startedAt).toLocaleString())}">View ↗</button></td></tr>`).join('') || '<tr><td colspan="7">No completed runs yet.</td></tr>';
}
async function poll() {
  if (pollBusy) return; pollBusy = true;
  try {
    const res = await fetch('/api/state'); if (!res.ok) throw new Error('The local console could not be reached.');
    state = await res.json();
    if (!state.config.credentialsReady || !state.config.k6Ready) notice('Local setup is incomplete. See test/load/README.md for k6 and saved-account setup.');
    if (state.active && lastActive !== state.active.id) { lastActive = state.active.id; following = true; detail = null; selected = null; }
    if (following && state.active && ['passed', 'failed', 'stopped'].includes(state.active.status) && state.active.directory && state.history.some(r => r.id === state.active.directory)) {
      selected = state.active.directory; following = false; detail = null; loadDetail(selected);
    }
    if (!selected && !following && state.history.length) { selected = state.history.find(r => r.users === 200)?.id || state.history[0].id; loadDetail(selected); }
    if (state.active?.error) notice(state.active.error);
    render();
  } catch (error) { notice(`${error.message} Start the server with npm run load:ui.`); }
  finally { pollBusy = false; }
}
poll(); setInterval(poll, 2000);
