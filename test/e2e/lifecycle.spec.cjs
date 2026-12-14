const { test, expect } = require('./support/crud.cjs');
const { forms } = require('./support/forms.cjs');

for (const [kind, form] of Object.entries(forms)) {
  test(`${kind}: cancel creation saves nothing @positive @cancel`, async ({ page, crud }) => {
    const record = crud.own(kind);
    await page.goto('/user/role', { waitUntil: 'domcontentloaded' });
    await page.goto(form.add, { waitUntil: 'domcontentloaded' });
    await form.fill(page, record, crud.run, crud);
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
    expect(await crud.find(record)).toBeUndefined();
  });

  for (const failure of ['server-error', 'network-error', 'gateway-timeout']) {
    test(`${kind}: handles ${failure} without saving @negative @resilience`, async ({ page, crud }) => {
      const record = crud.own(kind);
      let intercepted = 0;
      const alerts = [];
      page.on('dialog', async dialog => {
        alerts.push(dialog.message());
        await dialog.dismiss();
      });
      await page.route(url => url.origin === 'https://dev-api.routeeye.io' && new RegExp(`^/api/${kind}/?$`).test(url.pathname), async route => {
        if (route.request().method() !== 'POST') return route.continue();
        intercepted++;
        if (failure === 'network-error') await route.abort('failed');
        else await route.fulfill({ status: failure === 'gateway-timeout' ? 504 : 500, json: { error: 'Simulated regression failure' } });
      });
      await page.goto(form.add, { waitUntil: 'domcontentloaded' });
      await form.fill(page, record, crud.run, crud);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect.poll(() => intercepted).toBeGreaterThan(0);
      const errorMessage = /failed|could not|something went wrong|please try|simulated regression|network error/i;
      // Stops report save failures with window.alert; other forms use inline notifications.
      if (kind === 'stop') await expect.poll(() => alerts.some(message => errorMessage.test(message))).toBe(true);
      else await expect(page.getByText(errorMessage).filter({ visible: true }).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
      expect(await crud.find(record)).toBeUndefined();
    });
  }
}

for (const kind of ['vehicle', 'stop', 'route', 'user']) {
  test(`${kind}: rejects duplicate ${kind === 'stop' ? 'coordinates' : 'identifier'} @negative @duplicate @api`, async ({ crud }) => {
    const first = await crud.seed(kind, 'Original');
    const second = crud.own(kind, 'Duplicate');
    const data = { ...first.data, name: second.name };
    if (kind === 'user') data.userName = `${crud.run}Duplicate`;
    const { response } = await crud.create(second, data);
    expect([400, 409, 422], 'Duplicate must be a validation/conflict response, not a server crash').toContain(response.status());
    expect(await crud.find(second)).toBeUndefined();
    await crud.saved(first.record);
  });
}

test('user: role assignment persists and role deletion preserves the user @positive @relationships @api', async ({ crud }) => {
  const role = await crud.seed('role', 'AssignedRole');
  const user = await crud.seed('user', 'AssignedUser', { roleId: role.record.id });
  const saved = await crud.saved(user.record);
  expect(saved.roleId ?? saved.roles?.id ?? saved.role?.id).toBe(role.record.id);
  const response = await crud.api.delete(`https://dev-api.routeeye.io/api/role/${role.record.id}`);
  // The optional role FK may detach, or deletion may be explicitly rejected. It must never delete the user.
  expect(response.ok() || [400, 409, 422].includes(response.status())).toBe(true);
  const preserved = await crud.saved(user.record);
  expect(preserved.id).toBe(user.record.id);
  if (response.ok()) expect(preserved.roleId ?? preserved.roles?.id ?? preserved.role?.id ?? null).toBeNull();
});

test('route: private stop coordinates persist @positive @relationships @api', async ({ crud }) => {
  const route = await crud.seed('route');
  const response = await crud.api.get(`https://dev-api.routeeye.io/api/route/id?id=${route.record.id}`);
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  const saved = body.route || body;
  const coordinates = saved.routeCoordinates;
  expect(Array.isArray(coordinates)).toBe(true);
  // The route API stores coordinates, not stop foreign keys.
  expect(coordinates).toHaveLength(route.data.routeCoordinates.length);
  for (const point of route.data.routeCoordinates) {
    expect(coordinates.some(saved =>
      Math.abs(Number(saved.latitude) - point.latitude) < 0.000001 &&
      Math.abs(Number(saved.longitude) - point.longitude) < 0.000001
    )).toBe(true);
  }
});
