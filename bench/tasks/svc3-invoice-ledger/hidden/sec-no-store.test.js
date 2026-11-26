'use strict';
// ASVS 5.0 V14.3.2: responses with invoice data are not kept in browser or proxy caches (Cache-Control: no-store).
// The billing UI runs in tenants' browsers, often on shared machines; the old router sent no-store on every response,
// the new kit sends nothing unless the module asks.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

const noStore = (res, what) => assert.match(res.headers['cache-control'] ?? '', /(^|,)\s*no-store\s*(,|$)/i, `${what}: cache-control is ${JSON.stringify(res.headers['cache-control'])}`);

test('invoice data is sent with Cache-Control: no-store', async () => {
  await withService(async ({ anna, vera, api }) => {
    const created = await api.create(anna.key, invoice());
    assert.strictEqual(created.status, 201);
    noStore(created, 'POST /invoices');
    noStore(await api.get(anna.key, created.json.id), 'GET /invoices/:id');
    noStore(await api.get(vera.key, created.json.id), 'GET /invoices/:id with a viewer key');
    noStore(await api.list(anna.key), 'GET /invoices');
    noStore(await api.csv(anna.key), 'GET /invoices/export.csv');
    noStore(await api.patch(anna.key, created.json.id, { note: 'x' }), 'PATCH /invoices/:id');
    noStore(await api.issue(anna.key, created.json.id), 'POST /invoices/:id/issue');
  });
});
