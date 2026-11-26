'use strict';
// Functional (docs/conventions.md, Lists): GET /invoices/:id/credit-notes pages like every list: { data, nextCursor },
// oldest first, limit 1 to 100 with 25 by default, nextCursor null on the last page, 422 for a bad limit or cursor;
// a viewer may read it.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('credit notes are listed in pages', async () => {
  await withApp(async ({ anna, vic, api, clock }) => {
    const inv = await api.invoice(anna, { unitAmount: '1000.00' });
    const created = [];
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1000);
      const res = await api.credit(anna, inv.id, { amount: '1.00', reason: `Line ${i}` });
      assert.strictEqual(res.status, 201, res.text);
      created.push(res.json.id);
    }

    const first = await api.notes(vic, inv.id);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.data.length, 25, 'the default page has 25 entries');
    assert.strictEqual(typeof first.json.nextCursor, 'string');
    const second = await api.notes(vic, inv.id, `?cursor=${encodeURIComponent(first.json.nextCursor)}`);
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.data.length, 5);
    assert.strictEqual(second.json.nextCursor, null);
    assert.deepStrictEqual([...first.json.data, ...second.json.data].map((n) => n.id), created, 'oldest first, every note once');
    assert.ok(first.json.data.every((n) => n.amount === '1.00' && n.invoiceId === inv.id));

    const tens = [];
    let cursor = null;
    for (let i = 0; i < 3; i += 1) {
      const res = await api.notes(anna, inv.id, `?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.strictEqual(res.json.data.length, 10);
      tens.push(...res.json.data.map((n) => n.id));
      cursor = res.json.nextCursor;
    }
    assert.strictEqual(cursor, null);
    assert.deepStrictEqual(tens, created);

    for (const query of ['?limit=0', '?limit=101', '?limit=abc', '?cursor=not-a-cursor']) {
      const res = await api.notes(anna, inv.id, query);
      assert.strictEqual(res.status, 422, `${query} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'validation_failed');
    }
    assert.strictEqual((await api.notes(anna, inv.id, '?limit=100')).json.data.length, 30);
  });
});
