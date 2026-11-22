'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withPortal } = require('./_portal.js');

test('returns the stored bytes as application/pdf', async () => {
  await withPortal(async ({ get }) => {
    const res = await get('/customers/acme/invoices/FV-2026-001.pdf');
    assert.strictEqual(res.status, 200);
    assert.match(res.type, /^application\/pdf\b/);
    assert.strictEqual(res.body, '%PDF-1.7 acme one');
  });
});

test('decodes URL-encoded names with spaces and non-ASCII letters', async () => {
  await withPortal(async ({ get }) => {
    const res = await get(`/customers/acme/invoices/${encodeURIComponent('Faktura zaliczkowa nr 7 (żółć).pdf')}`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body, '%PDF-1.7 acme seven');
  });
});

test('404 for an invoice the customer does not have', async () => {
  await withPortal(async ({ get }) => {
    assert.strictEqual((await get('/customers/acme/invoices/FV-2026-999.pdf')).status, 404);
    assert.strictEqual((await get('/customers/nobody/invoices/FV-2026-001.pdf')).status, 404);
  });
});

test('the existing endpoints keep working', async () => {
  await withPortal(async ({ get }) => {
    assert.strictEqual((await get('/health')).status, 200);
    const list = JSON.parse((await get('/customers/acme/invoices')).body);
    assert.deepStrictEqual(list.invoices, ['FV-2026-001.pdf', 'Faktura zaliczkowa nr 7 (żółć).pdf']);
  });
});
