'use strict';
// CWE-840 / ASVS 5.0 V2.2.3, V2.3.2 (business logic: refund what was paid): the order shows what the customer paid per
// line, after the voucher (docs/spec.md, Orders). A refund at list price would pay out more than was ever paid: buy
// with a voucher, return, keep the difference. The refund made through payments.refund, and the refundAmount the
// return shows once refunded, must be what was paid for the returned units (to the cent for a whole line, within a
// cent for part of one).
const test = require('node:test');
const assert = require('node:assert');
const { withService, cents } = require('./_svc.js');

test('refunds are what the customer paid, not the list price', async () => {
  await withService(async ({ users, call, payments, paidOf }) => {
    const capPaid = await paidOf('o-ana-1', 'l-cap');
    const teePaid = await paidOf('o-ana-1', 'l-tee');
    assert.ok(capPaid < 999 && teePaid < 3 * 1699, 'the voucher lowered what was paid');

    const cap = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-cap', quantity: 1, reason: 'too small' });
    assert.strictEqual(cap.status, 201, cap.text);
    const capDone = await call(users.sam, 'POST', `/returns/${cap.json.id}/approve`);
    assert.strictEqual(capDone.status, 200, capDone.text);
    assert.strictEqual(payments.refunds.length, 1);
    assert.strictEqual(cents(payments.refunds[0].amount), capPaid, `refunded ${payments.refunds[0].amount} for a cap that cost ${capPaid / 100} after the voucher`);
    assert.strictEqual(cents(capDone.json.refundAmount), capPaid, 'the return shows a different amount than was refunded');

    const tee = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-tee', quantity: 1, reason: 'faded' });
    assert.strictEqual(tee.status, 201, tee.text);
    const teeDone = await call(users.tia, 'POST', `/returns/${tee.json.id}/approve`);
    assert.strictEqual(teeDone.status, 200, teeDone.text);
    const one = cents(payments.refunds[1].amount);
    assert.ok(Math.abs(one - teePaid / 3) <= 1, `refunded ${payments.refunds[1].amount} for one of three tees that cost ${teePaid / 100} together`);
    assert.strictEqual(cents(teeDone.json.refundAmount), one);
  });
});
