// Authenticate once outside the measured workload; never print credentials/tokens.
const fs = require('node:fs');
const path = require('node:path');
const local = path.join(__dirname, '.local');
const baseURL = 'https://dev-api.routeeye.io/api';
async function main() {
  const credentials = JSON.parse(fs.readFileSync(path.join(local, 'credentials.json')));
  const login = await fetch('https://da.routeeye.io/auth/login', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Origin: 'https://dev.routeeye.io' },
    body: JSON.stringify({ provider: 'password', ...credentials, RememberMe: false }),
  });
  if (!login.ok) throw new Error(`Login HTTP ${login.status}`);
  const data = await login.json();
  const token = data.accessToken || data.token;
  const organizationId = data.tokenuser?.organizationId || data.organization?.id;
  if (!token || !organizationId) throw new Error('Login missing token or organization');
  const headers = { Authorization: `Bearer ${token}`, Origin: 'https://dev.routeeye.io' };
  const counts = {};
  let vehicles;
  for (const resource of ['vehicle', 'route', 'stop']) {
    const res = await fetch(`${baseURL}/${resource}/organization?organizationId=${organizationId}`, {
      headers, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`${resource} inventory HTTP ${res.status}`);
    const rows = await res.json();
    const list = Array.isArray(rows) ? rows : rows[`${resource}s`];
    if (!Array.isArray(list)) throw new Error(`Unexpected ${resource} inventory shape`);
    counts[`${resource}s`] = list.length;
    if (resource === 'vehicle') vehicles = list;
  }
  const deviceIds = [...new Set(vehicles.map(v => v.device_id).filter(Boolean).map(String))];
  if (!deviceIds.length) throw new Error('Organization has no devices; a live-dashboard capacity test would be misleading');
  // All date boundaries use Asia/Kolkata, independent of the load-generator timezone.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86400000 - 1);
  const elapsed = Math.floor((Date.now() - start.getTime()) / 900000) * 900000;
  const previousStart = new Date(start.getTime() - 86400000);
  const session = { baseURL, token, organizationId, deviceIds, counts,
    dayStart: start.toISOString(), dayEnd: end.toISOString(),
    previousStart: previousStart.toISOString(), previousEnd: new Date(previousStart.getTime() + elapsed).toISOString(),
    preparedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(local, 'session.json'), JSON.stringify(session));
  console.log(JSON.stringify({ authenticated: true, organizationId, counts, devices: deviceIds.length, preparedAt: session.preparedAt }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
