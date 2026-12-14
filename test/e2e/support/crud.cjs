const { test: base, expect, request } = require('@playwright/test');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { LoginPage } = require('../pages/login.page.cjs');
const { credentials } = require('./credentials.cjs');
const { cacheFile, accountKey, readCached, writeCached } = require('./auth-cache.cjs');
const API = 'https://dev-api.routeeye.io/api';
const lists = { vehicle: '/vehicle/organization', stop: '/stop/organization', route: '/route/organization', role: '/role/organization' };

const test = base.extend({
  devAuth: [async ({ browser }, use, workerInfo) => {
    const baseURL = workerInfo.project.use.baseURL;
    if (new URL(baseURL).origin !== 'https://dev.routeeye.io') throw new Error('CRUD writes are restricted to the deployed dev site');
    const account = credentials();
    const file = cacheFile();
    const key = accountKey(account.email);
    const cached = readCached(file, key);
    if (cached) { await use(cached); return; }
    const context = await browser.newContext({ baseURL });
    context.setDefaultNavigationTimeout(20_000);
    context.setDefaultTimeout(10_000);
    let identity;
    try {
      const page = await context.newPage();
      await new LoginPage(page).signIn(account);
      identity = await page.evaluate(() => ({
        token: localStorage.getItem('authToken') || sessionStorage.getItem('authToken'),
        user: JSON.parse(localStorage.getItem('userState') || '{}').user,
        session: Object.fromEntries(Object.entries(sessionStorage)),
      }));
      identity.storage = await context.storageState();
      if (!identity.token || !identity.user?.organizationId || !identity.user?.id) throw new Error('Missing authenticated dev identity');
      writeCached(file, key, identity);
    } catch (error) {
      writeCached(file, key, null);
      throw error;
    } finally { await context.close(); }
    await use(identity);
  }, { scope: 'worker', timeout: 60_000 }],
  storageState: async ({ devAuth }, use) => use(devAuth.storage),
  page: async ({ page, devAuth }, use) => {
    await page.addInitScript(session => {
      if (location.origin === 'https://dev.routeeye.io' && localStorage.getItem('userState') && !sessionStorage.getItem('__pw_session_hydrated')) {
        for (const [key, value] of Object.entries(session)) sessionStorage.setItem(key, value);
        sessionStorage.setItem('__pw_session_hydrated', '1');
      }
    }, devAuth.session);
    await use(page);
  },
  crud: [async ({ page, devAuth }, use) => {
    const identity = devAuth;
    const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${identity.token}` }, timeout: 20_000 });
    const run = `PW${crypto.randomBytes(5).toString('hex')}`;
    const owned = [];
    const accounts = new Map();
    const ledger = path.resolve(__dirname, `../../load/.local/crud-${run}.json`);
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    const session = {
      run, page, api, user: identity.user,
      location: { latitude: Number((12.9 + crypto.randomInt(1, 90000) / 1e6).toFixed(6)), longitude: Number((77.5 + crypto.randomInt(1, 90000) / 1e6).toFixed(6)) },
      own(kind, label = kind) {
        const name = `${run} ${label}`;
        const record = { kind, name, updated: `${name} Updated` };
        owned.push(record);
        fs.writeFileSync(ledger, JSON.stringify({ run, owned, cleaned: false }, null, 2));
        return record;
      },
      async create(record, data) {
        const response = await api.post(`${API}/${record.kind}`, { data });
        const body = await response.json().catch(() => ({}));
        const row = body[record.kind] || body.data || body;
        if (response.ok() && row.id) {
          record.ids = [...(record.ids || []), row.id];
          record.id = row.id;
          fs.writeFileSync(ledger, JSON.stringify({ run, owned, cleaned: false }, null, 2));
        }
        return { response, row };
      },
      async seed(kind, label = kind, extra = {}) {
        const record = session.own(kind, label);
        let data = { name: record.name, organizationId: identity.user.organizationId };
        if (kind === 'vehicle') data = { ...data, VehicleNumber: `${run}${label}`, description: 'Isolated regression vehicle', ownershipType: 'ORGANIZATION', seatCapacity: 1, vehicle_color: '#00FF00' };
        if (kind === 'stop') data = { ...data, stopId: `${run}${label}`, ...session.location };
        if (kind === 'role') data.description = 'Isolated regression role';
        if (kind === 'user') {
          data = { ...data, email: `${run.toLowerCase()}${label.toLowerCase()}@example.invalid`, userName: `${run}${label}`, password: `Pw!${crypto.randomBytes(12).toString('hex')}7` };
          accounts.set(record.name, { email: data.email, password: data.password });
        }
        if (kind === 'route') {
          const origin = await session.seedStop(`${label}Origin`);
          const destination = await session.seedStop(`${label}Destination`, 0.004);
          data = { ...data, routeId: `${run}${label}`, routeType: 'UNI_DIRCTIONAL', routeColor: '#123456', routeCoordinates: [
            { stopId: origin.id, isStop: true, ...session.location },
            { stopId: destination.id, isStop: true, latitude: Number((session.location.latitude + 0.004).toFixed(6)), longitude: session.location.longitude },
          ] };
        }
        const { response, row } = await session.create(record, { ...data, ...extra });
        expect(response.ok(), `Seed ${kind}: HTTP ${response.status()} ${JSON.stringify(row).slice(0, 600)}`).toBeTruthy();
        await session.saved(record);
        return { record, row, data: { ...data, ...extra } };
      },
      async tokenFor(record) {
        const account = accounts.get(record.name);
        if (!account) throw new Error('Not a test-created account');
        const response = await api.post('https://da.routeeye.io/auth/login', { data: { provider: 'password', ...account, RememberMe: false }, headers: { Origin: 'https://dev.routeeye.io' } });
        expect(response.ok(), `Test-account login HTTP ${response.status()}`).toBeTruthy();
        const result = await response.json();
        const token = result.accessToken || result.token;
        if (!token) throw new Error('Test-account login returned no access token');
        return token;
      },
      async list(kind) {
        const url = kind === 'user' ? `/user/organization/${identity.user.organizationId}` : lists[kind];
        let response;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            response = await api.get(`${API}${url}`, { timeout: 10_000, maxRetries: 0 });
          } catch (error) {
            if (attempt === 1 || !/ECONNRESET|ETIMEDOUT|Timeout/i.test(error.message)) throw error;
            await new Promise(resolve => setTimeout(resolve, 500));
            continue;
          }
          if (![502, 503, 504].includes(response.status())) break;
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 500));
        }
        expect(response.ok(), `Read ${kind}: HTTP ${response.status()}`).toBeTruthy();
        const data = await response.json();
        const rows = Array.isArray(data) ? data : data[`${kind}s`];
        if (!Array.isArray(rows)) throw new Error(`Unexpected ${kind} inventory shape`);
        return rows;
      },
      async find(record, name = record.name) {
        const rows = (await session.list(record.kind)).filter(row => row.name === name);
        expect(rows.length, `Unique test-owned ${record.kind}`).toBeLessThanOrEqual(1);
        return rows[0];
      },
      async saved(record, name = record.name) {
        let row;
        await expect.poll(async () => Boolean(row = await session.find(record, name)), { timeout: 20_000 }).toBe(true);
        expect(row.id).toBeTruthy(); return row;
      },
      async seedStop(label, latitudeOffset = 0) {
        const record = session.own('stop', label);
        const response = await api.post(`${API}/stop`, { data: { name: record.name, stopId: `${run}${label}`, latitude: Number((session.location.latitude + latitudeOffset).toFixed(6)), longitude: session.location.longitude, organizationId: identity.user.organizationId, type: 'STOP' } });
        expect(response.ok(), `Create route fixture: HTTP ${response.status()}`).toBeTruthy();
        const row = await session.saved(record); record.id = row.id; return record;
      },
      async row(record, name = record.name) {
        const paths = { vehicle: '/Vehicle', stop: '/stop', route: '/route', user: '/user', role: '/user/role' };
        // User/role pages fetch their inventories on mount. Fleet dashboards can
        // render cached inventories, so do not require a new network request there.
        if (['user', 'role'].includes(record.kind)) {
          const endpoint = record.kind === 'user' ? `/user/organization/${identity.user.organizationId}` : lists[record.kind];
          const [response] = await Promise.all([
            page.waitForResponse(response => {
              const url = new URL(response.url());
              return url.origin === 'https://dev-api.routeeye.io' && url.pathname.replace(/\/$/, '') === `/api${endpoint}` && response.request().method() === 'GET';
            }, { timeout: 20_000 }),
            page.goto(paths[record.kind], { waitUntil: 'domcontentloaded' }),
          ]);
          expect(response.ok(), `Load ${record.kind} inventory in browser: HTTP ${response.status()}`).toBeTruthy();
        } else await page.goto(paths[record.kind], { waitUntil: 'domcontentloaded' });
        const search = page.getByPlaceholder(/search/i);
        await expect(search).toHaveCount(1);
        await search.fill(name);
        const row = page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
        await expect(row).toHaveCount(1); return row;
      },
      async mutation(kind, method, action) {
        const [response] = await Promise.all([page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.origin === 'https://dev-api.routeeye.io' && new RegExp(`^/api/${kind}(?:/\\d+)?/?$`).test(url.pathname) && response.request().method() === method;
        }, { timeout: 30_000 }), action()]);
        const result = await response.json().catch(() => ({}));
        const detail = typeof result.error === 'string' ? result.error.slice(0, 300) : '';
        expect(response.ok(), `${method} ${kind}: HTTP ${response.status()} ${detail}`).toBeTruthy();
      },
    };
    try { await use(session); }
    finally {
      const failures = [];
      const priority = { route: 0, vehicle: 1, user: 2, role: 3, stop: 4 };
      // Fetch each module inventory once before deleting and once afterwards.
      // Route tests own several stops; per-record inventory reads were redundant.
      for (const kind of Object.keys(priority)) {
        const records = owned.filter(record => record.kind === kind);
        if (!records.length) continue;
        try {
          const inventory = await session.list(kind);
          const matches = records.flatMap(record => {
            const rows = inventory.filter(row => row.name === record.name || row.name === record.updated);
            if (rows.length > 1 && !rows.every(row => record.ids?.includes(row.id))) throw new Error('Ambiguous owned record; refusing cleanup');
            return rows;
          });
          for (const row of matches) {
            if (!row.name.startsWith(`${run} `) || !row.id) throw new Error('Ownership check failed');
            const tail = ['role', 'user'].includes(kind) ? `/${row.id}` : '';
            const data = { id: row.id, vehicleId: row.id, organizationId: identity.user.organizationId, deletedBy: identity.user.id };
            const response = await api.delete(`${API}/${kind}${tail}`, { data });
            if (!response.ok()) throw new Error(`HTTP ${response.status()}`);
          }
          const remains = (await session.list(kind)).some(row => records.some(record => row.name === record.name || row.name === record.updated));
          if (remains) throw new Error('Record still listed after cleanup');
        } catch (error) { failures.push(`${kind} ${records.map(record => record.name).join(', ')}: ${error.message}`); }
      }
      await api.dispose();
      fs.writeFileSync(ledger, JSON.stringify({ run, owned, cleaned: failures.length === 0, failures }, null, 2));
      if (failures.length) throw new Error(`Test-record cleanup failed:\n${failures.join('\n')}`);
    }
  }, { timeout: 90_000 }],
});

module.exports = { test, expect };
