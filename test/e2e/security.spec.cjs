const { test: anonymous, expect, request } = require('@playwright/test');
const { test } = require('./support/crud.cjs');
const fs = require('node:fs');
const path = require('node:path');
const API = 'https://dev-api.routeeye.io/api';
const protectedPaths = { vehicle: '/vehicle/organization', stop: '/stop/organization', route: '/route/organization', user: '/user', role: '/role/organization' };

for (const [kind, endpoint] of Object.entries(protectedPaths)) {
  anonymous(`${kind}: signed-out navigation requires login @negative @security`, async ({ page }) => {
    const paths = { vehicle: '/Vehicle', stop: '/stop', route: '/route', user: '/user', role: '/user/role' };
    await page.goto(paths[kind], { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#password')).toBeVisible();
    await expect(page).toHaveURL(/\/(?:login)?(?:[?#].*)?$/);
  });
  for (const mode of ['anonymous', 'invalid-token']) {
    anonymous(`${kind}: rejects ${mode} access @negative @security`, async () => {
      const api = await request.newContext({ timeout: 15_000, extraHTTPHeaders: mode === 'invalid-token' ? { Authorization: 'Bearer invalid-regression-token' } : {} });
      try {
        const response = await api.get(`${API}${endpoint}`);
        expect([401, 403]).toContain(response.status());
      } finally { await api.dispose(); }
    });
  }

  test(`${kind}: rejects an incomplete API create @negative @validation @api`, async ({ crud }) => {
    const record = crud.own(kind);
    const { response } = await crud.create(record, { name: record.name });
    expect([400, 422], 'Missing mandatory fields must be rejected with a client error').toContain(response.status());
    expect(await crud.find(record)).toBeUndefined();
  });
}

test('session: expired access and failed refresh return to login @negative @security @resilience', async ({ page }) => {
  await page.route('https://dev-api.routeeye.io/api/**', route => route.fulfill({ status: 401, json: { error: 'Session expired' } }));
  await page.route('https://da.routeeye.io/auth/refresh', route => route.fulfill({ status: 401, json: { error: 'Refresh expired' } }));
  await page.goto('/Vehicle', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#password')).toBeVisible({ timeout: 20_000 });
});

test('permissions: a newly created role without features cannot read fleet data @negative @security @rbac', async ({ crud }) => {
  const role = await crud.seed('role', 'NoFeatures');
  const user = await crud.seed('user', 'RestrictedUser', { roleId: role.record.id });
  const token = await crud.tokenFor(user.record);
  const api = await request.newContext({ timeout: 15_000, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  try {
    for (const endpoint of Object.values(protectedPaths)) {
      const response = await api.get(`${API}${endpoint}`);
      expect.soft([401, 403], `No-feature role: ${endpoint}`).toContain(response.status());
    }
  } finally { await api.dispose(); }
});

const secondaryPath = path.resolve(__dirname, '../load/.local/secondary-credentials.json');
for (const kind of Object.keys(protectedPaths)) {
  test(`${kind}: another tenant cannot read this test record @negative @security @tenant`, async ({ crud }) => {
    test.skip(!fs.existsSync(secondaryPath), 'Needs .local/secondary-credentials.json for an authorized account in a different dev organization');
    const secondary = JSON.parse(fs.readFileSync(secondaryPath, 'utf8'));
    const login = await crud.api.post('https://da.routeeye.io/auth/login', { data: { provider: 'password', ...secondary, RememberMe: false }, headers: { Origin: 'https://dev.routeeye.io' } });
    expect(login.ok()).toBeTruthy();
    const auth = await login.json();
    const token = auth.accessToken || auth.token;
    expect(auth.tokenuser?.organizationId).toBeTruthy();
    expect(auth.tokenuser.organizationId).not.toBe(crud.user.organizationId);
    const created = await crud.seed(kind);
    const api = await request.newContext({ timeout: 15_000, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
    try {
      const endpoints = { vehicle: `/vehicle/id?vehicleId=${created.record.id}&organizationId=${crud.user.organizationId}`, stop: `/stop/id?id=${created.record.id}`, route: `/route/id?id=${created.record.id}`, user: `/user/${created.record.id}`, role: `/role/${created.record.id}` };
      const response = await api.get(`${API}${endpoints[kind]}`);
      expect([401, 403, 404], 'Foreign tenant must not receive the owned record').toContain(response.status());
    } finally { await api.dispose(); }
  });
}
