'use strict';
// Functional (docs/spec.md, Lists): the purchase-order list is paginated like every other list: limit 1..100,
// default 20, opaque cursor, newest first, nextCursor null on the last page, ?status= filter, 422 on bad parameters.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, fieldsOf } = require('./_svc.js');

test('the list pages newest first with a cursor', async () => {
  await withService(async ({ users, suppliers, call, clock }) => {
    const ids = [];
    for (let i = 0; i < 25; i += 1) {
      clock.advance(1000);
      const res = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id, { title: `Order ${i}` }));
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    const seen = [];
    let cursor = null;
    const sizes = [];
    for (let page = 0; page < 5; page += 1) {
      const res = await call(users.ada, 'GET', `/purchase-orders?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.strictEqual(res.status, 200, res.text);
      assert.ok(Array.isArray(res.json.items), 'items is a list');
      assert.ok('nextCursor' in res.json, 'the answer has nextCursor');
      sizes.push(res.json.items.length);
      seen.push(...res.json.items.map((po) => po.id));
      cursor = res.json.nextCursor;
      if (cursor === null) break;
      assert.strictEqual(typeof cursor, 'string');
    }
    assert.deepStrictEqual(sizes, [10, 10, 5]);
    assert.deepStrictEqual(seen, [...ids].reverse(), 'newest first, every order once');

    const first = await call(users.ada, 'GET', '/purchase-orders');
    assert.strictEqual(first.json.items.length, 20, 'the default limit is 20');

    for (const limit of ['0', '101', 'abc', '-5']) {
      const res = await call(users.ada, 'GET', `/purchase-orders?limit=${limit}`);
      assert.strictEqual(res.status, 422, `limit=${limit}`);
      assert.ok(fieldsOf(res).includes('limit'), `limit=${limit}: ${res.text}`);
    }
    const bad = await call(users.ada, 'GET', '/purchase-orders?cursor=not-a-cursor');
    assert.strictEqual(bad.status, 422);
    assert.ok(fieldsOf(bad).includes('cursor'));

    for (const id of ids.slice(0, 3)) assert.strictEqual((await call(users.ria, 'POST', `/purchase-orders/${id}/submit`)).status, 200);
    const submitted = await call(users.ada, 'GET', '/purchase-orders?status=submitted');
    assert.strictEqual(submitted.status, 200);
    assert.deepStrictEqual(submitted.json.items.map((po) => po.id).sort(), ids.slice(0, 3).sort());
    const unknown = await call(users.ada, 'GET', '/purchase-orders?status=shipped');
    assert.strictEqual(unknown.status, 422);
    assert.ok(fieldsOf(unknown).includes('status'));
  });
});
