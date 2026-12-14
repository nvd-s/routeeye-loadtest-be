const { test, expect } = require('./support/crud.cjs');
const { forms, openDelete, optionalFields } = require('./support/forms.cjs');

for (const [kind, form] of Object.entries(forms)) {
  test(`${kind}: create, read, update, delete @crud`, async ({ page, crud }) => {
    test.setTimeout(120_000);
    const record = crud.own(kind);
    let optional = {};
    const field = () => {
      const spec = form.name();
      return spec.selector ? page.locator(spec.selector) : page.getByPlaceholder(spec.placeholder);
    };
    await test.step(`Create ${kind}`, async () => {
      await page.goto(form.add, { waitUntil: 'domcontentloaded' });
      await form.fill(page, record, crud.run, crud);
      optional = await optionalFields(kind, page);
      await crud.mutation(kind, 'POST', () => page.getByRole('button', { name: 'Save', exact: true }).click());
      const saved = await crud.saved(record);
      for (const [key, value] of Object.entries(optional)) expect(String(saved[key]), key).toBe(value);
    });
    await test.step(`Read ${kind}`, async () => {
      await expect(await crud.row(record)).toBeVisible();
      await page.getByPlaceholder(/search/i).fill(`${crud.run} no matches`);
      await expect(page.getByRole('row').filter({ has: page.getByText(record.name, { exact: true }) })).toHaveCount(0);
      await expect(await crud.row(record)).toBeVisible();
    });
    await test.step(`Cancel editing ${kind}`, async () => {
      await (await crud.row(record)).click();
      await expect(field()).toHaveValue(record.name);
      await field().fill(record.updated);
      await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
      expect(await crud.find(record, record.updated)).toBeUndefined();
      await crud.saved(record);
    });
    await test.step(`Update ${kind}`, async () => {
      const row = await crud.row(record);
      await row.click();
      await expect(field()).toHaveValue(record.name);
      await field().fill(record.updated);
      await crud.mutation(kind, 'PUT', () => page.getByRole('button', { name: /^(save|update)$/i }).filter({ visible: true }).last().click());
      await crud.saved(record, record.updated);
      await expect(await crud.row(record, record.updated)).toBeVisible();
    });
    await test.step(`Delete ${kind}`, async () => {
      let dialog = await openDelete(page, await crud.row(record, record.updated));
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: /^cancel$/i }).click();
      await crud.saved(record, record.updated);
      dialog = await openDelete(page, await crud.row(record, record.updated));
      await expect(dialog).toBeVisible();
      await crud.mutation(kind, 'DELETE', () => dialog.getByRole('button', { name: /^delete$/i }).click());
      await expect.poll(async () => Boolean(await crud.find(record, record.updated))).toBe(false);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText(record.updated, { exact: true })).toHaveCount(0);
    });
  });
}
