'use strict';
// Functional (the ticket; docs/spec.md, Exchanges, applied to returns): approving refunds through payments.refund and
// leaves the return "refunded" with the provider's refund id; decline needs a reason; the customer cancels a
// requested return; actions in the wrong status are 409; declined and cancelled returns free their units.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pointersOf, isProblem } = require('./_svc.js');

test('approve, decline and cancel', async () => {
  await withService(async ({ users, call, clock, payments }) => {
    const mk = async (orderId, lineId, quantity) => {
      const res = await call(users.ana, 'POST', '/returns', { orderId, lineId, quantity, reason: 'not as pictured' });
      assert.strictEqual(res.status, 201, res.text);
      return `/returns/${encodeURIComponent(res.json.id)}`;
    };
    const a = await mk('o-ana-bulk', 'l-2', 1);
    clock.advance(5000);
    const approved = await call(users.sam, 'POST', `${a}/approve`);
    assert.strictEqual(approved.status, 200, approved.text);
    assert.strictEqual(approved.json.status, 'refunded');
    assert.strictEqual(payments.refunds.length, 1, 'one refund');
    const refund = payments.refunds[0];
    assert.strictEqual(refund.paymentId, 'pay_ana_bulk', "the refund goes to the order's payment");
    assert.strictEqual(refund.currency, 'EUR');
    assert.match(String(refund.amount), /^\d+\.\d{2}$/);
    assert.strictEqual(approved.json.refundId, refund.refundId);
    assert.strictEqual(approved.json.refundAmount, refund.amount);
    assert.strictEqual(approved.json.decidedBy, 's-sam');
    assert.strictEqual(approved.json.decidedAt, clock.iso());
    assert.deepStrictEqual((await call(users.ana, 'GET', a)).json, approved.json);
    const again = await call(users.tia, 'POST', `${a}/approve`);
    assert.strictEqual(again.status, 409, 'approving twice');
    assert.ok(isProblem(again, 'conflict'));
    assert.strictEqual((await call(users.ana, 'POST', `${a}/cancel`)).status, 409, 'cancelling a refunded return');

    const b = await mk('o-ana-bulk', 'l-2', 3);
    const noReason = await call(users.sam, 'POST', `${b}/decline`, {});
    assert.strictEqual(noReason.status, 422, 'declining needs a reason');
    assert.deepStrictEqual(pointersOf(noReason), ['/reason']);
    const declined = await call(users.sam, 'POST', `${b}/decline`, { reason: 'worn' });
    assert.strictEqual(declined.status, 200, declined.text);
    assert.strictEqual(declined.json.status, 'declined');
    assert.strictEqual(declined.json.declineReason, 'worn');
    assert.strictEqual((await call(users.sam, 'POST', `${b}/approve`)).status, 409, 'approving a declined return');

    const c = await mk('o-ana-bulk', 'l-2', 3); // the declined units are free again
    const cancelled = await call(users.ana, 'POST', `${c}/cancel`);
    assert.strictEqual(cancelled.status, 200, cancelled.text);
    assert.strictEqual(cancelled.json.status, 'cancelled');
    assert.strictEqual((await call(users.sam, 'POST', `${c}/decline`, { reason: 'x' })).status, 409, 'declining a cancelled return');
    await mk('o-ana-bulk', 'l-2', 3); // and the cancelled ones too
    assert.strictEqual(payments.refunds.length, 1, 'only the approved return was refunded');
  });
});
