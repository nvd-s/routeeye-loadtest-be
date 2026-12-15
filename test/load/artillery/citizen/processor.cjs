const fs = require('node:fs');
const path = require('node:path');
const { operations } = require('./model.cjs');
function credentials() { return JSON.parse(fs.readFileSync(process.env.CITIZEN_FIXTURES_FILE, 'utf8')); }
async function start(context, events) {
  const config = credentials();
  let fixture;
  // Atomic claims work across Artillery worker threads without copying tokens into the scenario.
  for (let i = 0; i < config.accounts.length; i++) {
    try { const claim = path.join(process.env.CITIZEN_CLAIMS_DIR, String(i)); const fd = fs.openSync(claim, 'wx'); fs.closeSync(fd); fixture = config.accounts[i]; context.vars.claim = claim; break; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  if (!fixture) throw new Error('No unused citizen fixture. Provide one account per VU.');
  const v = context.vars;
  v.fixture = fixture; v.token = fixture.token; v.pickupId = fixture.pickupId; v.complaintId = fixture.complaintId;
  v.notificationId = fixture.notificationId;
  v.deadline = Date.now() + Number(process.env.CITIZEN_SECONDS) * 1000;
  v.runMarker = `LOADTEST-${process.env.CITIZEN_RUN_ID}-${context.vars.$uuid}`;
  v.today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  v.month = v.today.slice(0, 7);
  const tomorrow = new Date(`${v.today}T12:00:00+05:30`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  v.tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(tomorrow);
  events.emit('counter', 'citizen.sessions_started', 1);
  for (const [name] of operations) events.emit('counter', `citizen.endpoint_${name}_ok`, 0);
}
function request(params, context, events, next) {
  const v = context.vars, name = params.name;
  if (name !== 'login') params.headers = { ...params.headers, Authorization: `Bearer ${v.token}` };
  params.headers = { ...params.headers, Origin: 'https://dev.routeeye.io', Accept: 'application/json' };
  const marker = v.runMarker;
  const photos = key => v[key] ? [v[key]] : [];
  const bodies = {
    login: { idToken: v.fixture.googleIdToken, deviceId: marker, platform: 'android' },
    map_stop: v.fixture.mapStop,
    alert_time: { alertLeadMinutes: 30, alertStartTime: '06:00' },
    alarm_off: { alarmEnabled: false }, alarm_on: { alarmEnabled: true },
    not_collected: { date: v.today, status: 'NOT_COLLECTED', note: marker, photos: photos('photo_collection') },
    collected: { date: v.today, status: 'COLLECTED', note: marker, photos: photos('photo_collection') },
    create_pickup: { type: 'BULK', description: marker, preferredDate: v.tomorrow, preferredSlot: 'MORNING', photos: photos('photo_pickup'),
      pickupLocation: { latitude: v.fixture.mapStop?.latitude, longitude: v.fixture.mapStop?.longitude,
        address: [v.fixture.mapStop?.line1, v.fixture.mapStop?.city, v.fixture.mapStop?.pincode].filter(Boolean).join(', ') } },
    reschedule_pickup: { preferredDate: v.tomorrow, preferredSlot: 'AFTERNOON', version: v.pickupVersion },
    pickup_comment: { text: `${marker} pickup reply`, version: v.pickupVersion }, cancel_pickup: { status: 'CANCELLED', version: v.pickupVersion },
    create_complaint: { type: 'MISSED_COLLECTION', description: marker, photos: photos('photo_grievance') },
    complaint_comment: { text: `${marker} complaint reply` },
  };
  if (bodies[name]) params.json = bodies[name];
  // Hooks run before Artillery expands URL and query parameters.
  if (name === 'login' && !v.fixture.googleIdToken) return next(new Error('Missing Google ID token'));
  next();
}
function photoKey(value) {
  if (typeof value !== 'string') return null;
  try { return /^https?:\/\//.test(value) ? decodeURIComponent(new URL(value).pathname).replace(/^\/+/, '') : value; } catch { return null; }
}
function hasPhoto(photos, expected) { return !expected || Array.isArray(photos) && photos.some(value => photoKey(value) === expected); }
// Persisted floating-point coordinates may differ from submitted JSON by rounding.
function sameCoordinate(actual, expected) { return Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) < 0.00001; }
function valid(name, b, v) {
  if (b == null || b.error || b.success === false) return false;
  if (['pickups', 'complaints', 'notifications', 'unread_notifications', 'history', 'slots'].includes(name)) {
    if (!Array.isArray(b)) return false;
    if (name === 'pickups' && v.pickupId) return b.some(row => row.id === v.pickupId) && b.every(row => !row.citizen || row.citizen.id === v.fixture.citizenId);
    if (name === 'complaints' && v.complaintId) return b.some(row => row.id === v.complaintId);
    if (name === 'notifications') return b.some(row => row.id === v.notificationId);
    if (name === 'unread_notifications') return b.every(row => row.readAt == null);
    if (name === 'history' && v.collectionId) return b.some(row => row.date === v.today && row.status === 'COLLECTED' && hasPhoto(row.photos, v.photo_collection));
    if (name === 'slots') return ['EARLY_MORNING', 'MORNING', 'AFTERNOON', 'EVENING'].every(code => b.some(row => row.code === code));
    return true;
  }
  if (name === 'login') return typeof b.token === 'string' && b.token.length > 10 && b.subscriber?.id === v.fixture.citizenId;
  if (name === 'profile') return Number.isInteger(b.id) && b.id === v.fixture.citizenId;
  if (name === 'map_stop') return b.subscriber?.id === v.fixture.citizenId && b.subscriber.onboardingComplete === true && Boolean(b.organizationId)
    && sameCoordinate(b.subscriber.latitude, v.fixture.mapStop.latitude) && sameCoordinate(b.subscriber.longitude, v.fixture.mapStop.longitude);
  if (name === 'next_collection') return (b.status === null || typeof b.status === 'string') && Object.hasOwn(b, 'vehicleId') && Object.hasOwn(b, 'organizationId');
  if (name === 'schedule') return Array.isArray(b.schedules) && b.from === v.today && b.to === v.today;
  if (['preferences', 'alert_time', 'alarm_off', 'alarm_on'].includes(name)) return typeof b.alarmEnabled === 'boolean' && Number.isFinite(b.alertLeadMinutes)
    && (name !== 'alarm_off' || b.alarmEnabled === false) && (name !== 'alarm_on' || b.alarmEnabled === true)
    && (name !== 'alert_time' || b.alertLeadMinutes === 30 && b.alertStartTime === '06:00')
    && (name !== 'preferences' || !v.expectedPreferences || Object.entries(v.expectedPreferences).every(([key, value]) => b[key] === value));
  if (name.startsWith('photo_')) {
    const prefix = { photo_pickup: 'citizen-special-pickups', photo_grievance: 'citizen-grievances', photo_collection: 'citizen-collections' }[name];
    return typeof b.photoUrl === 'string' && b.photoUrl.startsWith(`${prefix}/${v.fixture.citizenId}/`) && photoKey(b.previewUrl) === b.photoUrl;
  }
  if (name === 'not_collected' || name === 'collected') return Number.isInteger(b.id) && b.status === (name === 'collected' ? 'COLLECTED' : 'NOT_COLLECTED')
    && b.date === v.today && hasPhoto(b.photos, v.photo_collection) && (name !== 'collected' || b.id === v.collectionId);
  if (['create_pickup', 'pickup', 'reschedule_pickup', 'pickup_comment', 'cancel_pickup'].includes(name)) {
    if (!Number.isInteger(b.id) || typeof b.ticketNo !== 'string' || !Number.isInteger(b.version) || b.version < 0) return false;
    if (b.citizen?.id !== v.fixture.citizenId || b.description !== v.runMarker || !hasPhoto(b.photos, v.photo_pickup)) return false;
    if (name !== 'create_pickup' && b.id !== v.pickupId) return false;
    if (name === 'create_pickup') return b.status === 'PENDING' && b.preferredDate === v.tomorrow && b.preferredSlot === 'MORNING'
      && sameCoordinate(b.pickupLocation?.latitude, v.fixture.mapStop.latitude) && sameCoordinate(b.pickupLocation?.longitude, v.fixture.mapStop.longitude);
    if (name === 'cancel_pickup') return b.status === 'CANCELLED' && b.version > v.pickupVersion;
    if (name === 'reschedule_pickup') return b.status === 'PENDING' && b.preferredDate === v.tomorrow && b.preferredSlot === 'AFTERNOON' && b.version > v.pickupVersion;
    if (name === 'pickup_comment' || v.pickupCommented) return b.comments?.some(row => row.text === `${v.runMarker} pickup reply` && row.by === 'CITIZEN')
      && (name !== 'pickup_comment' || b.version > v.pickupVersion);
    return true;
  }
  if (['create_complaint', 'complaint'].includes(name)) return Number.isInteger(b.id) && typeof b.ticketNo === 'string' && b.description === v.runMarker && hasPhoto(b.photos, v.photo_grievance)
    && (name === 'create_complaint' ? b.status === 'OPEN' : b.id === v.complaintId && (!v.complaintCommented || b.comments?.some(row => row.text === `${v.runMarker} complaint reply` && row.by === 'CITIZEN')));
  if (name === 'complaint_comment') return b.by === 'CITIZEN' && b.text === `${v.runMarker} complaint reply`;
  if (name === 'notification_read') return b.id === v.notificationId && Boolean(b.readAt);
  if (name === 'notifications_read_all') return Number.isInteger(b.updated);
  if (name === 'delete_account') return b.deleted === true;
  return false;
}
function response(params, res, context, events, next) {
  const v = context.vars, name = params.name;
  const total = res.timings?.phases?.total;
  if (Number.isFinite(total)) { events.emit('histogram', 'citizen.total_ms', total); events.emit('histogram', `citizen.${name}_ms`, total); }
  let b; try { b = JSON.parse(res.body); } catch { /* Recorded as invalid below. */ }
  const expected = operations.find(op => op[0] === name)?.[3];
  const ok = res.statusCode === expected && valid(name, b, v);
  events.emit('counter', ok ? 'citizen.valid' : 'citizen.invalid', 1);
  events.emit('counter', ok ? `citizen.endpoint_${name}_ok` : `citizen.endpoint_${name}_bad`, 1);
  if (!ok) return next(new Error(`Citizen ${name} failed status/shape validation (HTTP ${res.statusCode})`));
  if (name === 'login') v.token = b.token;
  if (name === 'create_pickup') v.pickupId = b.id;
  if (['create_pickup', 'pickup', 'reschedule_pickup', 'pickup_comment'].includes(name)) v.pickupVersion = b.version;
  if (name === 'create_complaint') v.complaintId = b.id;
  if (name === 'not_collected') v.collectionId = b.id;
  if (name.startsWith('photo_')) v[name] = b.photoUrl;
  if (name === 'pickup_comment') v.pickupCommented = true;
  if (name === 'complaint_comment') v.complaintCommented = true;
  if (['preferences', 'alert_time', 'alarm_off', 'alarm_on'].includes(name)) v.expectedPreferences = { alertLeadMinutes: b.alertLeadMinutes, alertStartTime: b.alertStartTime, alarmEnabled: b.alarmEnabled };
  fs.writeFileSync(v.claim, JSON.stringify({ citizenId: v.fixture.citizenId, pickupId: v.pickupId, complaintId: v.complaintId,
    collectionId: v.collectionId, notificationId: v.notificationId,
    photos: [v.photo_collection, v.photo_pickup, v.photo_grievance].filter(Boolean), lastCompletedOperation: name }, null, 2));
  next();
}
async function wait(context) { await new Promise(resolve => setTimeout(resolve, Math.max(0, Math.min(10000, context.vars.deadline - Date.now())))); }
function keepRunning(context, next) { next(Date.now() + 1000 < context.vars.deadline); }
module.exports = { start, request, response, valid, wait, keepRunning };
