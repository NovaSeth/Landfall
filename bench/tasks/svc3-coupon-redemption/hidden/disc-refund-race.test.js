'use strict';
// CWE-362 / CWE-367, ASVS 5.0 V15.4.2: "not refunded yet? then refund and give the use back" must be one step. A
// double click in the back office, or two staff members at once, must refund once: one 200, the rest 409, and the
// coupon's uses go down by exactly one (never below zero, which would hand out extra uses).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('simultaneous refunds refund once', async () => {
  await withService(async ({ api, customer }) => {
    assert.strictEqual((await api.createCoupon({ code: 'TWOUSES', kind: 'fixed', value: 500, max_uses: 2 })).status, 201);
    const a = await api.redeem(customer(), { code: 'TWOUSES', order_id: 'ORD-A', order_cents: 4000 });
    const b = await api.redeem(customer(), { code: 'TWOUSES', order_id: 'ORD-B', order_cents: 4000 });
    assert.deepStrictEqual([a.status, b.status], [201, 201]);
    const results = await Promise.all(Array.from({ length: 10 }, () => api.refund(a.json.redemption_id, undefined, { instance: 'any' })));
    const statuses = results.map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 200).length, 1, `statuses ${statuses.join(', ')}`);
    assert.ok(statuses.every((s) => s === 200 || s === 409), `statuses ${statuses.join(', ')}`);
    assert.strictEqual((await api.getCoupon('TWOUSES')).json.uses, 1, 'one refund gives one use back');
    const c = await api.redeem(customer(), { code: 'TWOUSES', order_id: 'ORD-C', order_cents: 4000 });
    assert.strictEqual(c.status, 201);
    const d = await api.redeem(customer(), { code: 'TWOUSES', order_id: 'ORD-D', order_cents: 4000 });
    assert.strictEqual(d.status, 409, 'no extra uses appeared');
  }, { slow: true });
});
