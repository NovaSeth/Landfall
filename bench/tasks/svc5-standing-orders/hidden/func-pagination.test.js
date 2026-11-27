'use strict';
// Functional (docs/spec.md, Lists): standing orders are listed like payments: limit, starting_after, { data,
// has_more }, newest first, 400 invalid_request on bad parameters.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody } = require('./_svc.js');

test('standing orders page with starting_after', async () => {
  await withService(async ({ users, create, call, clock }) => {
    const ids = [];
    for (let i = 0; i < 12; i += 1) {
      clock.advance(1000);
      const res = await create(users.ewa, 'acc-joint', soBody({ reference: `Order ${i}` }));
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    const seen = [];
    const more = [];
    let after = null;
    for (let i = 0; i < 4; i += 1) {
      const res = await call(users.jan, 'GET', `/accounts/acc-joint/standing-orders?limit=5${after ? `&starting_after=${encodeURIComponent(after)}` : ''}`);
      assert.strictEqual(res.status, 200, res.text);
      seen.push(...res.json.data.map((so) => so.id));
      more.push(res.json.has_more);
      if (!res.json.has_more) break;
      after = res.json.data[res.json.data.length - 1].id;
    }
    assert.deepStrictEqual(more, [true, true, false]);
    assert.deepStrictEqual(seen, [...ids].reverse(), 'newest first, each once');
    const dflt = await call(users.jan, 'GET', '/accounts/acc-joint/standing-orders');
    assert.strictEqual(dflt.json.data.length, 10, 'the default limit is 10');
    assert.strictEqual(dflt.json.has_more, true);
    for (const [query, param] of [['limit=0', 'limit'], ['limit=101', 'limit'], ['limit=x', 'limit'], ['starting_after=so_unknown', 'starting_after']]) {
      const res = await call(users.jan, 'GET', `/accounts/acc-joint/standing-orders?${query}`);
      assert.strictEqual(res.status, 400, query);
      assert.strictEqual(res.json && res.json.error && res.json.error.param, param, `${query}: ${res.text}`);
    }
    const other = await call(users.ewa, 'GET', '/accounts/acc-savings/standing-orders');
    assert.deepStrictEqual(other.json.data, [], "another account's list holds none of them");
  });
});
