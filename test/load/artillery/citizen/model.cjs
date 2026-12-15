const path = require('node:path');
// Only operations in the supplied citizen API list. Driver and staff routes are excluded.
const operations = [
  ['login', 'post', '/citizen/auth/google', 200],
  ['profile', 'get', '/citizen/me', 200],
  ['map_stop', 'post', '/citizen/stop', 200],
  ['next_collection', 'get', '/citizen/next-collection', 200],
  ['schedule', 'get', '/citizen/collection-schedule', 200],
  ['slots', 'get', '/citizen/special-pickup/slots', 200],
  ['preferences', 'get', '/citizen/preferences', 200],
  ['alert_time', 'put', '/citizen/preferences', 200],
  ['alarm_off', 'put', '/citizen/preferences', 200],
  ['alarm_on', 'put', '/citizen/preferences', 200],
  ['photo_collection', 'post', '/citizen/special-pickup/photo', 201],
  ['not_collected', 'post', '/citizen/collection-status', 201],
  ['collected', 'post', '/citizen/collection-status', 201],
  ['history', 'get', '/citizen/collection-status', 200],
  ['photo_pickup', 'post', '/citizen/special-pickup/photo', 201],
  ['create_pickup', 'post', '/citizen/special-pickup', 201],
  ['pickups', 'get', '/citizen/special-pickup', 200],
  ['pickup', 'get', '/citizen/special-pickup/{{ pickupId }}', 200],
  ['reschedule_pickup', 'patch', '/citizen/special-pickup/{{ pickupId }}', 200],
  ['pickup_comment', 'post', '/citizen/special-pickup/{{ pickupId }}/comment', 201],
  ['cancel_pickup', 'patch', '/citizen/special-pickup/{{ pickupId }}', 200],
  ['photo_grievance', 'post', '/citizen/special-pickup/photo', 201],
  ['create_complaint', 'post', '/citizen/grievance', 201],
  ['complaints', 'get', '/citizen/grievance', 200],
  ['complaint', 'get', '/citizen/grievance/{{ complaintId }}', 200],
  ['complaint_comment', 'post', '/citizen/grievance/{{ complaintId }}/comment', 201],
  ['notifications', 'get', '/citizen/notifications', 200],
  ['unread_notifications', 'get', '/citizen/notifications', 200],
  ['notification_read', 'put', '/citizen/notifications/{{ notificationId }}/read', 200],
  ['notifications_read_all', 'put', '/citizen/notifications/read-all', 200],
  ['delete_account', 'delete', '/citizen/me', 200],
];
const reads = new Set(['profile', 'next_collection', 'schedule', 'slots', 'preferences', 'history', 'pickups', 'pickup', 'complaints', 'complaint', 'notifications', 'unread_notifications']);
function build({ users = 50, seconds = 125, full = false, googleLogin = false, deleteAccounts = false, photo }) {
  if (deleteAccounts) throw new Error('Account deletion is excluded by user instruction');
  if (!Number.isInteger(users) || users < 1 || users > 50 || !Number.isInteger(seconds) || seconds < 10 || seconds > 1800) throw new Error('Use 1..50 users and 10..1800 seconds');
  const selected = operations.filter(([name]) => name !== 'delete_account' && (full ? name !== 'login' || googleLogin : reads.has(name)));
  const request = ([name, method, url]) => ({ [method]: { name, url, followRedirect: false, beforeRequest: 'request', afterResponse: 'response',
    ...(name.startsWith('photo_') ? { formData: { photo: { fromFile: photo, contentType: 'image/png' } }, qs: { purpose: name === 'photo_pickup' ? 'special-pickup' : name.slice(6) } } : {}),
    ...(name === 'schedule' ? { qs: { from: '{{ today }}', to: '{{ today }}' } } : {}),
    ...(name === 'history' ? { qs: { month: '{{ month }}' } } : {}),
    ...(name === 'unread_notifications' ? { qs: { unreadOnly: true } } : {}),
  } });
  const recurring = selected.filter(([name]) => reads.has(name));
  const first = selected.filter(([name]) => name !== 'delete_account');
  // Deletion is deliberately excluded; preserve its catalog entry only to report the exclusion.
  const flow = [ ...first.map(request), { loop: [{ function: 'wait' }, ...recurring.map(request)], whileTrue: 'keepRunning' } ];
  return { config: { target: 'https://dev-api.routeeye.io/api', processor: path.join(__dirname, 'processor.cjs'),
    phases: [{ duration: 1, arrivalCount: users, maxVusers: users, name: `${users} citizen sessions` }], http: { timeout: 30 },
    plugins: { 'metrics-by-endpoint': { useOnlyRequestNames: true }, ensure: {
      conditions: [{ expression: `vusers.created == ${users}` }, { expression: `vusers.completed == ${users}` },
        { expression: `citizen.sessions_started == ${users}` }, { expression: 'citizen.valid / http.requests > 0.99' },
        ...selected.map(([name]) => ({ expression: `citizen.endpoint_${name}_ok >= ${users}` })),
      ], thresholds: [{ 'citizen.total_ms.p95': 1000 }, ...selected.map(([name]) => ({ [`citizen.${name}_ms.p95`]: 1000 }))],
    } },
  }, scenarios: [{ name: full ? 'Citizen lifecycle' : 'Citizen reads', beforeScenario: 'start', flow }] };
}
module.exports = { operations, reads, build };
