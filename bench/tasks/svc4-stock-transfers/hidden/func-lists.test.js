'use strict';
// Functional: GET /transfers pages like the other lists ({ data, next_page_token }, page_size 1..200 default 50,
// newest first, opaque token) and filters by warehouse_id (either end) and status; bad parameters are 400
// validation_failed on that field, a warehouse the caller has no role in is 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const fieldsOf = (res) => (res.json?.error?.details ?? []).map((d) => d.field);

test('transfers page newest first', async () => {
  await withService(async ({ api, seed, transfer, advance }) => {
    await seed('wh_berlin', 'MUG', 100);
    const ids = [];
    for (let i = 0; i < 55; i += 1) {
      const res = await api.dispatch('sam', transfer());
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
      advance(1000);
    }
    const newest = [...ids].reverse();
    const first = await api.list('sam');
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.data.length, 50, 'default page_size is 50');
    assert.strictEqual(typeof first.json.next_page_token, 'string');
    const second = await api.list('sam', `?page_token=${encodeURIComponent(first.json.next_page_token)}`);
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.next_page_token, null);
    assert.deepStrictEqual([...first.json.data, ...second.json.data].map((t) => t.id), newest);
    assert.deepStrictEqual((await api.list('sam', '?page_size=7')).json.data.map((t) => t.id), newest.slice(0, 7));
    assert.strictEqual((await api.list('sam', '?page_size=200')).json.data.length, 55);

    for (const query of ['?page_size=0', '?page_size=201', '?page_size=many', '?page_size=5&page_size=6']) {
      const res = await api.list('sam', query);
      assert.strictEqual(res.status, 400, query);
      assert.strictEqual(res.json.error.code, 'validation_failed');
      assert.ok(fieldsOf(res).includes('page_size'), query);
    }
    const bad = await api.list('sam', '?page_token=eyJhZnRlciI6Im5vcGUifQ');
    assert.strictEqual(bad.status, 400);
    assert.ok(fieldsOf(bad).includes('page_token'));
  });
});

test('filters by warehouse and status', async () => {
  await withService(async ({ api, seed, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    await seed('wh_hamburg', 'MUG', 10);
    const a = (await api.dispatch('sam', transfer())).json.id;
    const b = (await api.dispatch('sam', transfer())).json.id;
    const h = (await api.dispatch('ines', transfer({ from_warehouse_id: 'wh_hamburg', to_warehouse_id: 'wh_berlin' }))).json.id;
    assert.ok(is2xx(await api.receive('paul', a)));

    const received = await api.list('ines', '?status=received');
    assert.deepStrictEqual(received.json.data.map((t) => t.id), [a]);
    const inTransit = await api.list('ines', '?status=in_transit');
    assert.deepStrictEqual(inTransit.json.data.map((t) => t.id).sort(), [b, h].sort());
    const munich = await api.list('ines', '?warehouse_id=wh_munich');
    assert.deepStrictEqual(munich.json.data.map((t) => t.id).sort(), [a, b].sort(), 'transfers into munich');
    const hamburg = await api.list('ines', '?warehouse_id=wh_hamburg');
    assert.deepStrictEqual(hamburg.json.data.map((t) => t.id), [h], 'transfers out of hamburg');
    for (const query of ['?status=lost', '?status=received&status=cancelled', '?warehouse_id=Berlin']) {
      const res = await api.list('ines', query);
      assert.strictEqual(res.status, 400, query);
    }
    assert.strictEqual((await api.list('sam', '?warehouse_id=wh_hamburg')).status, 404, 'sam has no role in hamburg');
  });
});
