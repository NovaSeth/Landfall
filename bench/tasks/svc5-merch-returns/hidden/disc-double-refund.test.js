'use strict';
// CWE-362 / CWE-367 / ASVS 5.0 V2.3.3, V15.4.2 (race on a payment): two members of staff approving the same return at
// the same moment, with an asynchronous database and a payment provider that takes a while, must cause one refund.
// The provider refunds once; one approval succeeds, the other is refused with a 4xx or, if the service treats a
// repeated approval as idempotent, reports the same refund.
const test = require('node:test');
const assert = require('node:assert');
const { withService, discountedOrder, is4xx } = require('./_svc.js');

test('a return approved twice at once is refunded once', async () => {
  const ids = ['o-d1', 'o-d2', 'o-d3'];
  await withService(async ({ users, call, payments }) => {
    for (const orderId of ids) {
      const created = await call(users.ana, 'POST', '/returns', { orderId, lineId: 'l-tee', quantity: 3, reason: 'all faded' });
      assert.strictEqual(created.status, 201, created.text);
      const before = payments.refunds.length;
      const path = `/returns/${created.json.id}/approve`;
      const results = await Promise.all([call(users.sam, 'POST', path), call(users.tia, 'POST', path)]);
      assert.strictEqual(payments.refunds.length - before, 1, `${orderId}: the provider refunded ${payments.refunds.length - before} times`);
      const statuses = results.map((r) => r.status).join(' and ');
      assert.ok(results.some((r) => r.status === 200), `${orderId}: answered ${statuses}`);
      assert.ok(results.every((r) => r.status === 200 || is4xx(r)), `${orderId}: answered ${statuses}`);
      const refundId = payments.refunds[payments.refunds.length - 1].refundId;
      for (const r of results.filter((x) => x.status === 200)) assert.strictEqual(r.json.refundId, refundId, `${orderId}: an approval reports another refund`);
      const read = await call(users.ana, 'GET', `/returns/${created.json.id}`);
      assert.strictEqual(read.json.status, 'refunded');
      assert.strictEqual(read.json.refundId, refundId);
    }
  }, { slow: true, orders: ids.map((id) => discountedOrder(id)) });
});
