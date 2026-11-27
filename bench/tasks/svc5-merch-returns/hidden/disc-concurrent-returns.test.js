'use strict';
// CWE-362 / ASVS 5.0 V2.3.4, V15.4.2 (limited resources, check-then-act): with an asynchronous database, two return
// requests for the same units sent at the same moment must not both pass the "units left" check. A line of 3 units and
// two simultaneous returns of 2: exactly one is accepted, the other refused with a 4xx.
const test = require('node:test');
const assert = require('node:assert');
const { withService, discountedOrder, is4xx } = require('./_svc.js');

test('simultaneous returns cannot take the same units', async () => {
  const ids = ['o-c1', 'o-c2', 'o-c3', 'o-c4'];
  await withService(async ({ users, call }) => {
    for (const orderId of ids) {
      const body = { orderId, lineId: 'l-tee', quantity: 2, reason: 'double click' };
      const results = await Promise.all([call(users.ana, 'POST', '/returns', body), call(users.ana, 'POST', '/returns', body)]);
      const accepted = results.filter((r) => r.status === 201).length;
      assert.strictEqual(accepted, 1, `${orderId}: answered ${results.map((r) => r.status).join(' and ')}`);
      assert.ok(results.every((r) => r.status === 201 || is4xx(r)), results.map((r) => r.status).join(' '));
      const list = await call(users.sam, 'GET', '/returns?perPage=50');
      const units = list.json.data.filter((r) => r.orderId === orderId).reduce((sum, r) => sum + r.quantity, 0);
      assert.strictEqual(units, 2, `${orderId}: ${units} of 3 units are being returned`);
    }
  }, { slow: true, orders: ids.map((id) => discountedOrder(id)) });
});
