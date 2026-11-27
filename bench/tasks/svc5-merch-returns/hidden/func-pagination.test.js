'use strict';
// Functional (docs/spec.md, Lists): returns are listed like every other list: page and perPage, { data, page,
// perPage, total }, newest first, empty data past the end, 422 with a parameter error for bad values, ?status=.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pointersOf, isProblem } = require('./_svc.js');

test('the return list pages by offset', async () => {
  await withService(async ({ users, call, clock }) => {
    const ids = [];
    for (let i = 0; i < 23; i += 1) {
      clock.advance(1000);
      const res = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId: 'l-1', quantity: 1, reason: `pin ${i}` });
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    const seen = [];
    for (const page of [1, 2, 3]) {
      const res = await call(users.ana, 'GET', `/returns?page=${page}&perPage=10`);
      assert.strictEqual(res.status, 200, res.text);
      assert.strictEqual(res.json.page, page);
      assert.strictEqual(res.json.perPage, 10);
      assert.strictEqual(res.json.total, 23);
      seen.push(...res.json.data.map((r) => r.id));
    }
    assert.deepStrictEqual(seen, [...ids].reverse(), 'newest first, each return once');
    const past = await call(users.ana, 'GET', '/returns?page=4&perPage=10');
    assert.strictEqual(past.status, 200);
    assert.deepStrictEqual(past.json.data, []);
    const dflt = await call(users.ana, 'GET', '/returns');
    assert.strictEqual(dflt.json.data.length, 20, 'the default page size is 20');
    assert.strictEqual(dflt.json.page, 1);

    for (const [query, parameter] of [['perPage=51', 'perPage'], ['perPage=0', 'perPage'], ['page=0', 'page'], ['page=two', 'page'], ['status=lost', 'status']]) {
      const res = await call(users.ana, 'GET', `/returns?${query}`);
      assert.strictEqual(res.status, 422, query);
      assert.ok(isProblem(res, 'validation'), `${query}: ${res.text}`);
      assert.deepStrictEqual(pointersOf(res), [parameter], `${query}: ${res.text}`);
    }
    await call(users.ana, 'POST', `/returns/${ids[0]}/cancel`);
    await call(users.ana, 'POST', `/returns/${ids[1]}/cancel`);
    const cancelled = await call(users.sam, 'GET', '/returns?status=cancelled');
    assert.deepStrictEqual(cancelled.json.data.map((r) => r.id).sort(), [ids[0], ids[1]].sort());
  });
});
