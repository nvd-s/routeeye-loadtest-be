const { test, expect } = require('./support/crud.cjs');
const { isolateWrites } = require('./support/module-safety.cjs');

for (const frequency of ['Daily', 'Weekly', 'Monthly', 'One time']) {
  test(`schedule: ${frequency} recurrence exposes fields and blocks incomplete submission @modules @schedule @recurrence`, async ({ page }) => {
    const writes = await isolateWrites(page);
    await page.goto('/schedule/add', { waitUntil: 'domcontentloaded' });
    await page.locator('input[name="name"]').fill('Automation Recurrence');
    await page.locator('input[name="repitation"]').locator('..').getByRole('combobox').click();
    await page.getByRole('option', { name: frequency, exact: true }).click();
    await expect(page.locator('input[name="repitation"]')).toHaveValue({ Daily: 'DAILY', Weekly: 'WEEKLY', Monthly: 'MONTHLY', 'One time': 'ONETIME' }[frequency]);
    await page.getByRole('button', { name: 'Save', exact: true }).last().click();
    await expect(page.getByText('Route is required', { exact: true })).toBeVisible();
    if (frequency === 'Weekly') await expect(page.getByText('Select at least one day', { exact: true })).toBeVisible();
    expect(writes.filter(w => w.path.includes('/schedule'))).toHaveLength(0);
  });
}

for (const value of ['', '   ', 'Automation Schedule']) {
  test(`schedule: incomplete form rejects name ${JSON.stringify(value)} @modules @schedule @negative`, async ({ page }) => {
    const writes = await isolateWrites(page);
    await page.goto('/schedule/add', { waitUntil: 'domcontentloaded' });
    await page.locator('input[name="name"]').fill(value);
    await page.getByRole('button', { name: 'Save', exact: true }).last().click();
    if (!value.trim()) await expect(page.getByText('Schedule name is required', { exact: true })).toBeVisible();
    await expect(page.getByText('Route is required', { exact: true })).toBeVisible();
    expect(writes.filter(w => w.path.includes('/schedule'))).toHaveLength(0);
  });
}

test('schedule: cancellation saves nothing @modules @schedule @positive', async ({ page }) => {
  const writes = await isolateWrites(page);
  await page.goto('/schedule', { waitUntil: 'domcontentloaded' });
  await page.goto('/schedule/add', { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="name"]').fill('Automation Cancelled Schedule');
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  await expect(page).toHaveURL(/\/schedule$/);
  expect(writes.filter(w => w.path.includes('/schedule'))).toHaveLength(0);
});

test('schedule: search returns empty results and clears @modules @schedule @listing', async ({ page }) => {
  await isolateWrites(page);
  await page.goto('/schedule', { waitUntil: 'domcontentloaded' });
  const search = page.getByPlaceholder('Search routes', { exact: true });
  await search.fill('PW-no-schedule-' + Date.now());
  await expect(page.locator('table').first().locator('tbody input[type="checkbox"]')).toHaveCount(0);
  await search.fill('');
  await expect(search).toHaveValue('');
});
