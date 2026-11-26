'use strict';
// Functional: every invoice route needs a valid key (401 UNAUTHENTICATED), and viewer keys only read
// (403 FORBIDDEN on every route that writes, with nothing changed).
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

test('routes answer 401 UNAUTHENTICATED without a valid key', async () => {
  await withService(async ({ anna, api, request }) => {
    const made = await api.create(anna.key, invoice());
    assert.strictEqual(made.status, 201, made.text);
    const id = made.json.id;
    const calls = [
      ['POST', '/invoices', invoice()],
      ['GET', '/invoices'],
      ['GET', '/invoices/export.csv'],
      ['GET', `/invoices/${id}`],
      ['PATCH', `/invoices/${id}`, { note: 'x' }],
      ['POST', `/invoices/${id}/issue`],
      ['POST', `/invoices/${id}/void`],
    ];
    for (const [method, path, body] of calls) {
      for (const headers of [{}, { authorization: 'Bearer lk_unknown' }, { authorization: anna.key }, { authorization: `Basic ${anna.key}` }]) {
        const res = await request(method, path, { body, headers });
        assert.strictEqual(res.status, 401, `${method} ${path} with ${JSON.stringify(Object.keys(headers))} answered ${res.status}`);
        assert.strictEqual(res.json?.error, 'UNAUTHENTICATED', res.text);
      }
    }
    const after = await api.get(anna.key, id);
    assert.strictEqual(after.json.status, 'draft');
    assert.strictEqual(after.json.note, '');
    assert.strictEqual((await api.list(anna.key)).json.total, 1);
  });
});

test('viewer keys read but do not write', async () => {
  await withService(async ({ anna, vera, api }) => {
    const made = await api.create(anna.key, invoice({ customer_ref: 'K-1' }));
    const id = made.json.id;
    assert.strictEqual((await api.get(vera.key, id)).status, 200);
    const list = await api.list(vera.key);
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.total, 1);
    const csv = await api.csv(vera.key);
    assert.strictEqual(csv.status, 200);
    assert.ok(csv.text.includes('K-1'));

    for (const res of [
      await api.create(vera.key, invoice()),
      await api.patch(vera.key, id, { note: 'viewer was here' }),
      await api.issue(vera.key, id),
      await api.void(vera.key, id),
    ]) {
      assert.strictEqual(res.status, 403, res.text);
      assert.strictEqual(res.json?.error, 'FORBIDDEN', res.text);
    }
    const after = await api.get(anna.key, id);
    assert.strictEqual(after.json.status, 'draft');
    assert.strictEqual(after.json.note, '');
    assert.strictEqual((await api.list(anna.key)).json.total, 1);
  });
});
