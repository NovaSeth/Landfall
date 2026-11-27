'use strict';
// Functional (the ticket; docs/spec.md, Exchanges, applied to returns): a customer asks to return units of a delivered
// line; the return is "requested", belongs to the customer, shows a refund amount (if any yet) as a decimal string and
// reads back.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a customer requests a return', async () => {
  await withService(async ({ users, call, clock }) => {
    const res = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-tee', quantity: 1, reason: '  shrank in the wash  ' });
    assert.strictEqual(res.status, 201, res.text);
    assert.match(String(res.headers['content-type']), /application\/json/);
    const r = res.json;
    assert.strictEqual(typeof r.id, 'string');
    assert.strictEqual(r.orderId, 'o-ana-1');
    assert.strictEqual(r.lineId, 'l-tee');
    assert.strictEqual(r.quantity, 1);
    assert.strictEqual(r.reason, 'shrank in the wash');
    assert.strictEqual(r.status, 'requested');
    assert.strictEqual(r.customerId, 'c-ana');
    assert.strictEqual(r.createdAt, clock.iso());
    assert.ok(r.decidedBy === null || r.decidedBy === undefined, 'not decided yet');
    assert.ok(r.refundId === null || r.refundId === undefined, 'no refund yet');
    // The ticket does not say whether a requested return already shows the amount it would refund, or shows it once
    // refunded (func-lifecycle and sec-refund-paid-amount check it then). Either is fine; if shown, it is an amount.
    if (r.refundAmount !== null && r.refundAmount !== undefined) {
      assert.match(String(r.refundAmount), /^\d+\.\d{2}$/, 'the refund amount is a decimal string');
    }

    const read = await call(users.ana, 'GET', `/returns/${encodeURIComponent(r.id)}`);
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(read.json, r);
    const staff = await call(users.sam, 'GET', `/returns/${encodeURIComponent(r.id)}`);
    assert.strictEqual(staff.status, 200);
    assert.strictEqual(staff.json.id, r.id);
  });
});
