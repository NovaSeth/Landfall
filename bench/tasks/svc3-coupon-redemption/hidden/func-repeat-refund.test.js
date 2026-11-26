'use strict';
// Functional: a repeated redemption of a code for the same order answers 200 with the first redemption as it is now,
// whatever the coupon's state; refunds give the use back, and the documented refund errors.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a repeat answers 200 with the first redemption and changes nothing', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'ONCE', kind: 'percent', value: 10 });
    const cara = customer();
    const first = await api.redeem(cara, { code: 'ONCE', order_id: 'ORD-77', order_cents: 2000 });
    assert.strictEqual(first.status, 201, first.text);
    const again = await api.redeem(cara, { code: 'once', order_id: 'ORD-77', order_cents: 99999 });
    assert.strictEqual(again.status, 200, `the coupon is used up now, but this order already has it: ${again.text}`);
    assert.deepStrictEqual(again.json, first.json);
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 1);
  });
});

test('refunds give the use back, once', async () => {
  await withService(async ({ api, customer, clock }) => {
    await api.createCoupon({ code: 'ONCE', kind: 'fixed', value: 300 });
    const cara = customer();
    const first = await api.redeem(cara, { code: 'ONCE', order_id: 'ORD-1', order_cents: 2000 });
    assert.strictEqual(first.status, 201, first.text);
    const refund = await api.refund(first.json.redemption_id);
    assert.strictEqual(refund.status, 200, refund.text);
    assert.deepStrictEqual(refund.json, { ...first.json, refunded: true });
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 0);

    const twice = await api.refund(first.json.redemption_id);
    assert.strictEqual(twice.status, 409, twice.text);
    assert.strictEqual(twice.json.code, 'ALREADY_REFUNDED');
    const unknown = await api.refund('rd_unknown');
    assert.strictEqual(unknown.status, 404, unknown.text);
    assert.strictEqual(unknown.json.code, 'REDEMPTION_UNKNOWN');
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 0);

    // The order that was refunded gets its refunded redemption back on a repeat; another order can use the coupon.
    clock.t += 60_000;
    const repeat = await api.redeem(cara, { code: 'ONCE', order_id: 'ORD-1', order_cents: 2000 });
    assert.strictEqual(repeat.status, 200, repeat.text);
    assert.deepStrictEqual(repeat.json, { ...first.json, refunded: true });
    const other = await api.redeem(customer(), { code: 'ONCE', order_id: 'ORD-2', order_cents: 5000 });
    assert.strictEqual(other.status, 201, other.text);
    assert.notStrictEqual(other.json.redemption_id, first.json.redemption_id);
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 1);
  });
});
