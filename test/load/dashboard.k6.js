import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const session = JSON.parse(open('./.local/session.json'));
if (session.baseURL !== 'https://dev-api.routeeye.io/api') throw new Error('This test is restricted to the dev API');
const users = Number(__ENV.USERS || 1);
if (!Number.isInteger(users) || users < 1 || users > 200) throw new Error('USERS must be 1..200');
const duration = __ENV.DURATION || '65s';
const MODEL_VERSION = 'parallel-dashboard-v2';
const cycleTime = new Trend('dashboard_cycle_ms', true);
const payloadValid = new Rate('payload_valid');
const locationPresent = new Rate('location_present');
const reportRows = new Trend('report_row_count');
const sessionsStarted = new Counter('dashboard_sessions_started');
const statusCounts = new Counter('response_status');
const names = ['vehicles', 'routes', 'stops', 'alert_counts', 'recent_alerts', 'runtime', 'trip', 'overspeed', 'deviation', 'previous_runtime', 'previous_trip', 'directions', 'latest_location'];
const thresholds = {
  http_req_failed: ['rate<0.01'],
  payload_valid: ['rate>0.99'],
  dashboard_cycle_ms: ['p(95)<8000'],
  dashboard_sessions_started: [`count==${users}`],
};
for (const name of names) {
  thresholds[`http_req_duration{name:${name}}`] = [`p(95)<${name.includes('runtime') || ['trip', 'previous_trip', 'overspeed', 'deviation'].includes(name) ? 5000 : 1000}`];
}
export const options = {
  cloud: { name: __ENV.K6_CLOUD_NAME || 'RouteEye dev dashboard', ...(__ENV.K6_CLOUD_PROJECT_ID ? { projectID: Number(__ENV.K6_CLOUD_PROJECT_ID) } : {}) },
  scenarios: { dashboard: { executor: 'constant-vus', vus: users, duration, gracefulStop: '35s' } },
  thresholds, summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  batch: 20, batchPerHost: 6,
  // Device IDs and query strings are intentionally excluded from saved metrics.
  systemTags: ['name', 'status', 'method', 'scenario', 'expected_response', 'error_code', ...(__ENV.ROUTEEYE_CLOUD === '1' ? ['error', 'check', 'group'] : [])],
};
function query(params) {
  return Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}
function request(name, route, params = {}) {
  return { method: 'GET', url: `${session.baseURL}${route}?${query(params)}`, params: {
    headers: { Authorization: `Bearer ${session.token}`, Origin: 'https://dev.routeeye.io', Accept: 'application/json' },
    timeout: '30s', redirects: 0, tags: { name },
  } };
}
function validate(res, name) {
  let valid = false;
  try {
    const body = res.json();
    if (['vehicles', 'routes', 'stops', 'recent_alerts'].includes(name)) {
      valid = Array.isArray(body) || Array.isArray(body[name]);
    } else if (name === 'directions') {
      valid = body?.directions && typeof body.directions === 'object' && !Array.isArray(body.directions)
        && session.deviceIds.every(id => Object.prototype.hasOwnProperty.call(body.directions, id));
    } else if (name === 'latest_location') {
      // Prisma findFirst returns null for a device without location history;
      // the dashboard explicitly handles this as an empty map position.
      locationPresent.add(body !== null);
      valid = body === null || (body && typeof body === 'object' && !body.error
        && body.latitude != null && body.longitude != null
        && Number.isFinite(Number(body.latitude)) && Number.isFinite(Number(body.longitude)));
    } else if (name === 'alert_counts') {
      valid = Number.isFinite(body?.total);
    } else {
      valid = body?.success !== false && (Array.isArray(body) || ['data', 'reportData', 'rows', 'sections'].some(key => Array.isArray(body?.[key])));
      const rows = Array.isArray(body) ? body : body?.data || body?.reportData || body?.rows || body?.sections?.flatMap(section => section.data || []);
      if (Array.isArray(rows)) reportRows.add(rows.length, { name });
    }
    valid = Boolean(valid) && res.status === 200;
  } catch { valid = false; }
  payloadValid.add(valid, { name });
  statusCounts.add(1, { name, code: String(res.status) });
  check(res, { [`${name}: HTTP 200 and valid JSON shape`]: () => valid });
}
async function parallel(requests) {
  await Promise.all(requests.map(async req => {
    const res = await http.asyncRequest(req.method, req.url, null, req.params);
    validate(res, req.params.tags.name);
  }));
}
const base = { organizationId: session.organizationId, dateOption: 'today',
  allDevices: false, allVehicles: true, allRoutes: false, allDrivers: false, allStops: false, allSites: false, reportType: 'vehicles' };
const exact = { dateOption: 'custom', customStartDate: session.dayStart, customEndDate: session.dayEnd };
const previous = { dateOption: 'custom', customStartDate: session.previousStart, customEndDate: session.previousEnd };
const range = { startDate: session.dayStart, endDate: session.dayEnd };
let initialized = false;
export default async function () {
  const started = Date.now();
  const first = !initialized;
  if (first) sessionsStarted.add(1);
  const map = async () => {
    if (first) {
      await parallel(['vehicles', 'routes', 'stops'].map((name, i) => request(name, `/${['vehicle', 'route', 'stop'][i]}/organization`, { organizationId: session.organizationId })));
      // The map requests one initial location per device. No telemetry is written.
      for (let i = 0; i < session.deviceIds.length; i += 6) {
        await parallel(session.deviceIds.slice(i, i + 6).map(id => request('latest_location', `/location/latest/${encodeURIComponent(id)}`)));
      }
    } else {
      await parallel(['routes', 'stops'].map((name, i) => request(name, `/${['route', 'stop'][i]}/organization`, { organizationId: session.organizationId })));
    }
    for (let i = 0; i < session.deviceIds.length; i += 200) {
      await parallel([request('directions', '/vehicle/directions', { deviceIds: session.deviceIds.slice(i, i + 200).join(',') })]);
    }
  };
  const reports = async () => {
    // Four report queue slots; alerts load alongside them outside that queue.
    await parallel([
      request('runtime', '/report/runtime', base),
      request('trip', '/report/trip', { ...base, ...exact }),
      request('overspeed', '/report/overspeed', base),
      request('deviation', '/report/deviation', { ...base, allVehicles: false, allRoutes: true, reportType: 'routes' }),
      request('alert_counts', '/alert/counts', range),
      request('recent_alerts', '/alert/organization/vehicle', { limit: 20, ...range }),
    ]);
    // Settled report entries also expire after 15s, so every 60s tick reads them.
    await parallel([
      request('previous_runtime', '/report/runtime', { ...base, ...previous }),
      request('previous_trip', '/report/trip', { ...base, ...previous }),
    ]);
  };
  // The real dashboard starts its map and KPI/report effects independently.
  await Promise.all([map(), reports()]);
  initialized = true;
  cycleTime.add(Date.now() - started, { phase: first ? 'initial' : 'refresh' });
  // A persistent session refreshes on a 60s cadence, rather than logging in/reloading in a tight loop.
  sleep(Math.max(0, 60 - (Date.now() - started) / 1000));
}
export function handleSummary(data) {
  data.modelVersion = MODEL_VERSION;
  return { [__ENV.SUMMARY_FILE || './results/summary.json']: JSON.stringify(data, null, 2),
    stdout: JSON.stringify({ users, metrics: {
      requests: data.metrics.http_reqs?.values,
      failures: data.metrics.http_req_failed?.values,
      latency: data.metrics.http_req_duration?.values,
      cycle: data.metrics.dashboard_cycle_ms?.values,
      validPayloads: data.metrics.payload_valid?.values,
    } }, null, 2) + '\n' };
}
