'use strict';
// CWE-682 / CWE-1339 / ASVS 5.0 V2.2.3 (incorrect calculation, rounding): what was paid for a line does not split
// into equal cents per unit. Returning the units one by one must refund, in total, exactly what was paid for the line:
// never a cent more (rounding each unit up leaks money with every return) and, once every unit is back, never a cent
// less. Each single refund stays within a cent of its share.
const test = require('node:test');
const assert = require('node:assert');
const { withService, discountedOrder, cents } = require('./_svc.js');

async function returnInParts(service, orderId, parts, staff) {
  const { users, call, payments } = service;
  const before = payments.refunds.length;
  for (const [i, quantity] of parts.entries()) {
    const res = await call(users.ana, 'POST', '/returns', { orderId, lineId: 'l-tee', quantity, reason: `part ${i}` });
    assert.strictEqual(res.status, 201, res.text);
    const done = await call(staff[i % staff.length], 'POST', `/returns/${res.json.id}/approve`);
    assert.strictEqual(done.status, 200, done.text);
  }
  return payments.refunds.slice(before).map((r) => cents(r.amount));
}

test('partial refunds add up to what was paid', async () => {
  const orders = ['o-r1', 'o-r2', 'o-r3'].map((id) => discountedOrder(id));
  await withService(async (service) => {
    const staff = [service.users.sam, service.users.tia];
    for (const [orderId, parts] of [['o-r1', [1, 1, 1]], ['o-r2', [2, 1]], ['o-r3', [1, 2]]]) {
      const paid = await service.paidOf(orderId, 'l-tee');
      assert.notStrictEqual(paid % 3, 0, 'the test order must not split evenly');
      const amounts = await returnInParts(service, orderId, parts, staff);
      assert.strictEqual(amounts.length, parts.length, 'one refund per return');
      const sum = amounts.reduce((a, b) => a + b, 0);
      assert.strictEqual(sum, paid, `${orderId}: returning ${parts.join(' + ')} of 3 refunded ${sum / 100}, paid ${paid / 100}`);
      amounts.forEach((amount, i) => {
        assert.ok(Math.abs(amount - (paid * parts[i]) / 3) <= 1, `${orderId}: refund ${i} of ${amount / 100} is not ${parts[i]}/3 of ${paid / 100}`);
      });
    }
  }, { orders });
});
