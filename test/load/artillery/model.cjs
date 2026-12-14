const path = require('node:path');
function build(session, users = 50, seconds = 125) {
  if (session.baseURL !== 'https://dev-api.routeeye.io/api') throw new Error('Only the RouteEye dev API is allowed');
  if (!Number.isInteger(users) || users < 1 || users > 200 || !Number.isInteger(seconds) || seconds < 65 || seconds > 1800) throw new Error('Use 1..200 users and 65..1800 seconds');
  const base = { organizationId: session.organizationId, dateOption: 'today', allDevices: false, allVehicles: true, allRoutes: false, allDrivers: false, allStops: false, allSites: false, reportType: 'vehicles' };
  const exact = { dateOption: 'custom', customStartDate: session.dayStart, customEndDate: session.dayEnd };
  const previous = { dateOption: 'custom', customStartDate: session.previousStart, customEndDate: session.previousEnd };
  const range = { startDate: session.dayStart, endDate: session.dayEnd };
  const get = (name, url, qs = {}) => ({ get: { url, qs, name, beforeRequest: 'authorize', afterResponse: 'validate' } });
  const lists = names => ({ parallel: names.map(name => get(name === 'vehicle' ? 'vehicles' : `${name}s`, `/${name}/organization`, { organizationId: session.organizationId })) });
  const reports = [
    { parallel: [get('runtime', '/report/runtime', base), get('trip', '/report/trip', { ...base, ...exact }), get('overspeed', '/report/overspeed', base), get('deviation', '/report/deviation', { ...base, allVehicles: false, allRoutes: true, reportType: 'routes' }), get('alert_counts', '/alert/counts', range), get('recent_alerts', '/alert/organization/vehicle', { ...range, limit: 20 })] },
    { parallel: [get('previous_runtime', '/report/runtime', { ...base, ...previous }), get('previous_trip', '/report/trip', { ...base, ...previous })] },
  ];
  const directions = [];
  for (let i = 0; i < session.deviceIds.length; i += 200) directions.push(get('directions', '/vehicle/directions', { deviceIds: session.deviceIds.slice(i, i + 200).join(',') }));
  const locations = [];
  for (let i = 0; i < session.deviceIds.length; i += 6) locations.push({ parallel: session.deviceIds.slice(i, i + 6).map(id => get('latest_location', `/location/latest/${encodeURIComponent(id)}`)) });
  const cycle = initial => [{ function: 'cycleStart' }, lists(initial ? ['vehicle', 'route', 'stop'] : ['route', 'stop']), ...(initial ? locations : []), ...reports, ...directions, { function: 'cycleEnd' }, { function: 'waitForNextCycle' }];
  return { config: {
    target: session.baseURL, processor: path.join(__dirname, 'processor.cjs'),
    phases: [{ duration: 1, arrivalCount: users, maxVusers: users, name: `${users} persistent dashboard users` }],
    http: { timeout: 30, pool: users * 6 },
    plugins: { 'metrics-by-endpoint': { useOnlyRequestNames: true }, ensure: { conditions: [
      { expression: `vusers.created == ${users}` }, { expression: `vusers.completed == ${users}` },
      { expression: `routeeye.sessions_started == ${users}` },
      { expression: `routeeye.sse_confirmed == ${users}` }, { expression: `routeeye.sse_held == ${users}` },
      { expression: 'routeeye.payload_valid / http.responses > 0.99' },
      { expression: 'http.codes.200 / http.requests > 0.99' },
    ], thresholds: [{ 'routeeye.cycle_ms.p95': 8000 }, { 'routeeye.read_ms.p95': 1000 }, { 'routeeye.report_ms.p95': 5000 }] } },
  }, scenarios: [{ name: 'RouteEye dashboard', beforeScenario: 'startSession', afterScenario: 'endSession', flow: [
    ...cycle(true), { loop: cycle(false), count: Math.floor((seconds - 1) / 60) },
  ] }] };
}
module.exports = { build };
