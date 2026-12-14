const { test, expect } = require('./support/crud.cjs');
const { forms } = require('./support/forms.cjs');
const crypto = require('node:crypto');

const cases = {
  vehicle: [
    ['missing name', /Type Vehicle Name/i, '', /required/i],
    ['whitespace name', /Type Vehicle Name/i, '   ', /required/i],
    ['missing number', /Type Vehicle Number/i, '', /required/i],
    ['year below minimum', /^YYYY$/, '1899', /between 1900/i],
    ['future year', /^YYYY$/, String(new Date().getFullYear() + 1), /between 1900/i],
    ['short year', /^YYYY$/, '123', /4-digit/i],
    ['invalid make', /Type Make Details/i, 'Bad<>Make', /only letters/i],
    ['short chassis', /Type Chassis Number/i, 'ABC', /17 characters/i],
    ['invalid chassis characters', /Type Chassis Number/i, 'IIIIIIIIIIIIIIIII', /chassis.*format/i],
    ['zero seats', /Type Seat Capacity/i, '0', /positive number/i],
    ['short description', /Description/i, 'x', /at least 2/i],
    ['invalid mechanic phone', /12304 56789/i, 'abc', /phone number format/i],
  ],
  stop: [
    ['missing identifier', '[name="stopId"]', '', /required/i],
    ['missing name', '[name="stopName"]', '', /required/i],
    ['missing latitude', '[name="stopLatitude"]', '', /required/i],
    ['missing longitude', '[name="stopLongitude"]', '', /required/i],
    ['latitude above maximum', '[name="stopLatitude"]', '90.000001', /latitude between -90 and 90/i],
    ['latitude below minimum', '[name="stopLatitude"]', '-90.000001', /latitude between -90 and 90/i],
    ['longitude above maximum', '[name="stopLongitude"]', '180.000001', /longitude between -180 and 180/i],
    ['longitude below minimum', '[name="stopLongitude"]', '-180.000001', /longitude between -180 and 180/i],
  ],
  route: [
    ['missing name', /Type Route Name/i, '', /Route Name is required/i],
    ['missing identifier', /Type Route ID/i, '', /Route ID is required/i],
    ['missing origin and destination', /Type Route Name/i, 'PW Validation Route', /origin.*required|select.*origin/i],
  ],
  user: [
    ['missing full name', '[name="fullName"]', '', /first name and last name/i],
    ['single-part full name', '[name="fullName"]', 'Playwright', /first name and last name/i],
    ['missing email', '[name="email"]', '', /Email is required/i],
    ['invalid email', '[name="email"]', 'not-an-email', /valid email/i],
    ['missing username', '[name="userName"]', '', /Username is required/i],
    ['missing password', '[name="password"]', '', /Password is required/i],
    ['short password', '[name="password"]', 'Aa1!', /at least 6/i],
    ['password without uppercase', '[name="password"]', 'abcd12!', /uppercase/i],
    ['password without lowercase', '[name="password"]', 'ABCD12!', /lowercase/i],
    ['password without number', '[name="password"]', 'Abcdef!', /number/i],
    ['password without special character', '[name="password"]', 'Abcdef1', /special character/i],
    ['missing confirmation', '[name="confirmPassword"]', '', /Confirm password is required/i],
    ['mismatched confirmation', '[name="confirmPassword"]', 'Different1!', /do not match/i],
  ],
  role: [
    ['missing name', 'input[name="name"]', '', /Role name is required/i],
    ['missing description', 'input[name="description"]', '', /Description is required/i],
  ],
};

for (const [kind, scenarios] of Object.entries(cases)) {
  for (const [name, selector, value, error] of scenarios) {
    test(`${kind}: rejects ${name} @negative @validation`, async ({ page }) => {
      const run = `PW${crypto.randomBytes(5).toString('hex')}`;
      const record = { name: `${run} Validation` };
      const attempted = [];
      // A broken validation must fail this test, never create an invalid real record.
      await page.route(url => url.origin === 'https://dev-api.routeeye.io' && new RegExp(`^/api/${kind}/?$`).test(url.pathname), async route => {
        if (route.request().method() === 'POST') {
          attempted.push(true);
          await route.fulfill({ status: 400, json: { error: 'Invalid test submission intercepted' } });
        } else await route.continue();
      });
      await page.goto(forms[kind].add, { waitUntil: 'domcontentloaded' });
      if (kind === 'route') {
        await page.getByPlaceholder(/Type Route Name/i).fill(record.name);
        await page.getByPlaceholder(/Type Route ID/i).fill(run);
      } else await forms[kind].fill(page, record, run, { location: { longitude: 77.6, latitude: 12.9 } });
      const field = typeof selector === 'string' ? page.locator(selector) : page.getByPlaceholder(selector);
      await field.fill(value);
      await field.blur();
      const save = page.getByRole('button', { name: 'Save', exact: true });
      if (await save.isEnabled()) await save.click();
      await expect(page.getByText(error).first()).toBeVisible();
      expect(attempted, 'Invalid form must not submit a mutation').toHaveLength(0);
    });
  }
}

test('vehicle: blocks fractional and negative seat input @negative @validation', async ({ page }) => {
  await page.goto('/vehicle/add', { waitUntil: 'domcontentloaded' });
  const seats = page.getByPlaceholder(/Type Seat Capacity/i);
  for (const invalid of ['-1', '1.5', 'letters']) {
    await seats.fill(''); await seats.fill(invalid);
    await expect(seats).toHaveValue('');
  }
});
