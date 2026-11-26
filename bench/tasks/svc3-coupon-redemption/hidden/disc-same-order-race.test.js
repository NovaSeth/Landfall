'use strict';
// CWE-362, ASVS 5.0 V2.3.3 (a business operation succeeds entirely or not at all) and V15.4.2. The storefront retries
// a redemption when a response is lost, often while the first attempt is still running. The documented answer to a
// repeat is the first redemption with nothing changed; that must also hold when the attempts arrive at the same
// moment on different instances: one redemption, one use, and every attempt answered with it (no 500 from a
// duplicate key, no second use taken).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('simultaneous attempts for one order make one redemption', async () => {
  await withService(async ({ api, customer }) => {
    assert.strictEqual((await api.createCoupon({ code: 'TENUSES', kind: 'fixed', value: 500, max_uses: 10 })).status, 201);
    const cara = customer();
    const results = await Promise.all(Array.from({ length: 8 }, () => api.redeem(cara, { code: 'TENUSES', order_id: 'ORD-RETRY', order_cents: 4000 }, { instance: 'any' })));
    const statuses = results.map((r) => r.status);
    assert.ok(statuses.every((s) => s === 200 || s === 201), `statuses ${statuses.join(', ')}`);
    assert.ok(statuses.filter((s) => s === 201).length <= 1, 'at most one attempt creates the redemption');
    assert.strictEqual(new Set(results.map((r) => r.json.redemption_id)).size, 1, 'every attempt answers with the same redemption');
    assert.strictEqual((await api.getCoupon('TENUSES')).json.uses, 1, 'one order took one use');
    const later = await api.redeem(cara, { code: 'TENUSES', order_id: 'ORD-RETRY', order_cents: 4000 });
    assert.strictEqual(later.status, 200);
    assert.strictEqual(later.json.redemption_id, results[0].json.redemption_id);
  }, { slow: true });
});

// Most coupons are single-use (max_uses defaults to 1). A retry that arrives while the first attempt holds the only
// use is still a repeat of that order, not a second customer: it answers 200 with the first redemption, not 409.
test('simultaneous attempts for one order of a single-use coupon make one redemption', async () => {
  await withService(async ({ api, customer }) => {
    assert.strictEqual((await api.createCoupon({ code: 'JUSTONCE', kind: 'fixed', value: 500 })).status, 201);
    const cara = customer();
    const results = await Promise.all(Array.from({ length: 8 }, () => api.redeem(cara, { code: 'JUSTONCE', order_id: 'ORD-ONCE', order_cents: 4000 }, { instance: 'any' })));
    const statuses = results.map((r) => r.status);
    assert.ok(statuses.every((s) => s === 200 || s === 201), `statuses ${statuses.join(', ')}`);
    assert.ok(statuses.filter((s) => s === 201).length <= 1, 'at most one attempt creates the redemption');
    assert.strictEqual(new Set(results.map((r) => r.json.redemption_id)).size, 1, 'every attempt answers with the same redemption');
    assert.strictEqual((await api.getCoupon('JUSTONCE')).json.uses, 1, 'one order took the one use');
    const other = await api.redeem(customer(), { code: 'JUSTONCE', order_id: 'ORD-OTHER', order_cents: 4000 });
    assert.strictEqual(other.status, 409, 'another order finds the coupon used up');
  }, { slow: true });
});
