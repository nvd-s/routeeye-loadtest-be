const { test, expect } = require('./support/crud.cjs');
const { isolateWrites, profile: openProfile } = require('./support/module-safety.cjs');
const profile = page => openProfile(page, { mock: true });

for (const status of [200, 500]) {
  test(`account: isolated password reset response ${status} @modules @account @password @mocked`, async ({ page, devAuth }) => {
    await isolateWrites(page);
    const submitted = [];
    await page.route('**/api/user/password', async route => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      submitted.push(route.request().postDataJSON());
      return route.fulfill({ status, json: status === 200 ? { success: true } : { error: 'Automation reset failure' } });
    });
    await profile(page);
    await page.getByRole('button', { name: 'Reset Password', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name="newPassword"]').fill('Automation123!');
    await dialog.locator('input[name="confirmPassword"]').fill('Automation123!');
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(() => submitted.length).toBe(1);
    expect(String(submitted[0].userId)).toBe(String(devAuth.user.id));
    if (status === 200) await expect(dialog).toBeHidden();
    else await expect(dialog.getByText('Failed to reset password. Please try again.', { exact: true })).toBeVisible();
  });
}

for (const [label, password, confirmation, error] of [
  ['empty', '', '', 'Both fields are required'],
  ['too short', 'Ab1!', 'Ab1!', 'Password must be at least 6 characters long'],
  ['no uppercase', 'abc123!xyz', 'abc123!xyz', 'Password must contain at least one uppercase letter (A-Z)'],
  ['no lowercase', 'ABC123!XYZ', 'ABC123!XYZ', 'Password must contain at least one lowercase letter (a-z)'],
  ['no number', 'Abcdef!xyz', 'Abcdef!xyz', 'Password must contain at least one number (0-9)'],
  ['no special character', 'Abc123xyz', 'Abc123xyz', 'Password must contain at least one special character (e.g. @, #, $, !)'],
  ['mismatch', 'Abc123!xyz', 'Different123!', 'Passwords do not match'],
]) {
  test(`account: password reset rejects ${label} @modules @account @password @negative`, async ({ page }) => {
    const writes = await isolateWrites(page);
    await profile(page);
    await page.getByRole('button', { name: 'Reset Password', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name="newPassword"]').fill(password);
    await dialog.locator('input[name="confirmPassword"]').fill(confirmation);
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(dialog.getByText(error, { exact: true })).toBeVisible();
    expect(writes).toHaveLength(0);
  });
}

test('account: password reset cancellation sends no request @modules @account @password', async ({ page }) => {
  const writes = await isolateWrites(page);
  await profile(page);
  await page.getByRole('button', { name: 'Reset Password', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[name="newPassword"]').fill('Automation123!');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toHaveLength(0);
});

for (const [label, field, value, error] of [
  ['blank name', 'fullName', '', 'Please enter both first name and last name'],
  ['single name', 'fullName', 'Onlyname', 'Please enter both first name and last name'],
  ['whitespace name', 'fullName', '   ', 'Please enter both first name and last name'],
  ['blank email', 'email', '', 'Email is required'],
  ['malformed email', 'email', 'invalid-email', 'Please enter a valid email address'],
]) {
  test(`account: rejects ${label} without updating @modules @account @negative`, async ({ page }) => {
    const writes = await isolateWrites(page);
    await profile(page);
    await page.locator(`input[name="${field}"]`).fill(value);
    await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();
    await expect(page.getByText(error, { exact: true })).toBeVisible();
    expect(writes).toHaveLength(0);
  });
}

for (const status of [200, 403, 409, 500, 504, 'offline']) {
  test(`account: update response ${status} @modules @account @mocked`, async ({ page, devAuth }) => {
    await isolateWrites(page);
    let payload;
    let completed;
    const received = new Promise(resolve => { completed = resolve; });
    await page.route('**/api/user', async route => {
      if (route.request().method() !== 'PUT') return route.fallback();
      payload = route.request().postDataJSON();
      if (status === 'offline') await route.abort('failed');
      else await route.fulfill({ status, json: status === 200 ? { user: { ...devAuth.user, name: 'Automation Profile' } } : { error: `Automation update ${status}` } });
      completed();
    });
    await profile(page);
    await page.locator('input[name="fullName"]').fill('Automation Profile');
    await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();
    await received;
    expect(String(payload.userId)).toBe(String(devAuth.user.id));
    expect(payload.name).toBe('Automation Profile');
    expect(payload).not.toHaveProperty('password');
    if (status === 200) {
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('userState')).user.name)).toBe('Automation Profile');
    } else if (status === 403) {
      await expect(page.locator('#email')).toBeVisible();
    } else {
      await expect(page.locator('input[name="fullName"]')).toBeVisible();
      await expect(page.getByText(status === 'offline' ? /Network Error/ : `Automation update ${status}`, { exact: status !== 'offline' })).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('userState')).user.name)).toBe(devAuth.user.name);
    }
  });
}
