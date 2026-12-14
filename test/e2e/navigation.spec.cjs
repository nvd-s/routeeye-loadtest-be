const { test, expect } = require('./support/crud.cjs');
const { test: anonymous } = require('@playwright/test');
const { isolateWrites, profile } = require('./support/module-safety.cjs');

for (const [name, url, control] of [
  ['alerts', '/alert', /search/i],
  ['schedules', '/schedule', 'Search routes'],
  ['settings', '/settings', null],
]) {
  test(`${name}: desktop menu link opens module @modules @navigation @menu`, async ({ page }) => {
    await isolateWrites(page);
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    const link = page.locator(`.new-nav-menu a[href="${url}"]`).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
  });
  test(`${name}: direct navigation, reload and browser history @modules @navigation @live`, async ({ page }) => {
    await isolateWrites(page);
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    const anchor = control ? page.getByPlaceholder(control, { exact: true }) : page.getByRole('tab', { name: 'Application', exact: true });
    await expect(anchor).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(anchor).toBeVisible();
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goForward({ waitUntil: 'domcontentloaded' });
    await expect(anchor).toBeVisible();
  });
  anonymous(`${name}: signed-out direct navigation requires authentication @modules @negative @security`, async ({ page }) => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#email')).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
  });
}

test('account: organization action navigates from profile menu @modules @navigation @account', async ({ page }) => {
  await isolateWrites(page);
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await page.locator('.dh-profile .dh-image').click();
  await page.locator('.profile-popup').getByText('My Organization', { exact: true }).click();
  await expect(page).toHaveURL(/\/organization$/);
});

test('account: profile menu opens own account and cancellation preserves details @modules @account @mocked', async ({ page, devAuth }) => {
  const writes = await isolateWrites(page);
  await profile(page, { mock: true });
  const name = page.locator('input[name="fullName"]');
  await expect(name).toHaveValue(devAuth.user.name);
  await name.fill('Automation Cancelled');
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(writes).toHaveLength(0);
  await profile(page, { mock: true });
  await expect(name).toHaveValue(devAuth.user.name);
});

test('account: logout clears access and prevents dashboard return @modules @account @security', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await page.locator('.dh-profile .dh-image').click();
  await page.locator('.profile-popup').getByText('Logout', { exact: true }).click();
  await expect(page.locator('#email')).toBeVisible();
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#email')).toBeVisible();
  expect(await page.evaluate(() => Boolean(localStorage.getItem('authToken') || sessionStorage.getItem('authToken')))).toBe(false);
});
