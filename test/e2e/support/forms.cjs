const crypto = require('node:crypto');

const forms = {
  vehicle: { add: '/vehicle/add', name: () => ({ placeholder: /Type Vehicle Name/i }),
    async fill(page, record, run) {
      await page.getByPlaceholder(/Type Vehicle Name/i).fill(record.name);
      await page.getByPlaceholder(/Type Vehicle Number/i).fill(run.toUpperCase());
    } },
  stop: { add: '/stop/add', name: () => ({ selector: '[name="stopName"]' }),
    async fill(page, record, run, crud) {
      for (const [name, value] of Object.entries({ stopId: run, stopName: record.name, stopLongitude: String(crud.location.longitude), stopLatitude: String(crud.location.latitude) }))
        await page.locator(`[name="${name}"]`).fill(value);
    } },
  route: { add: '/route/add', name: () => ({ placeholder: /Type Route Name/i }),
    async fill(page, record, run, crud) {
      const origin = await crud.seedStop('Origin');
      const destination = await crud.seedStop('Destination', 0.004);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByPlaceholder(/Type Route Name/i).fill(record.name);
      await page.getByPlaceholder(/Type Route ID/i).fill(run);
      await page.getByRole('radio', { name: 'One Way Route', exact: true }).check();
      await page.getByRole('combobox').filter({ hasText: 'Select start point from dropdown' }).click();
      await page.getByRole('option', { name: origin.name, exact: true }).click();
      await page.getByRole('combobox').filter({ hasText: 'Select end point from dropdown' }).click();
      await page.getByRole('option', { name: destination.name, exact: true }).click();
    } },
  user: { add: '/user/AddUser', name: () => ({ selector: '[name="fullName"]' }),
    async fill(page, record, run) {
      const password = `Pw!${crypto.randomBytes(12).toString('hex')}7`;
      for (const [name, value] of Object.entries({ fullName: record.name, email: `${run.toLowerCase()}@example.invalid`, userName: run, password, confirmPassword: password }))
        await page.locator(`[name="${name}"]`).fill(value);
    } },
  role: { add: '/user/role', name: () => ({ selector: 'input[name="name"]' }),
    async fill(page, record) {
      await page.getByRole('button', { name: 'Create Role', exact: true }).click();
      await page.locator('input[name="name"]').fill(record.name);
      await page.locator('input[name="description"]').fill('Isolated Playwright role without assigned permissions');
    } },
};

async function openDelete(page, row) {
  const remove = row.getByRole('button', { name: /^delete$/i });
  if (await remove.count()) await remove.click();
  else { await row.click(); await page.getByRole('button', { name: /^delete$/i }).click(); }
  return page.getByRole('dialog');
}

async function optionalFields(kind, page) {
  if (kind === 'vehicle') {
    await page.getByPlaceholder(/Type Make Details/i).fill('Playwright Motors');
    await page.getByPlaceholder(/Type Model/i).fill('Model-1');
    await page.getByPlaceholder(/^YYYY$/).fill('1900');
    await page.getByPlaceholder(/Type Seat Capacity/i).fill('1');
    return { Make: 'Playwright Motors', Model: 'Model-1', Year: '1900', seatCapacity: '1' };
  }
  if (kind === 'stop') {
    await page.locator('[name="landmark"]').fill('Playwright fixture landmark');
    await page.locator('input[name="description"], textarea[name="description"]').fill('Isolated optional details');
    return { landmark: 'Playwright fixture landmark', description: 'Isolated optional details' };
  }
  if (kind === 'user') {
    await page.locator('[name="department"]').fill('Quality Assurance');
    return { department: 'Quality Assurance' };
  }
  return {};
}

module.exports = { forms, openDelete, optionalFields };
