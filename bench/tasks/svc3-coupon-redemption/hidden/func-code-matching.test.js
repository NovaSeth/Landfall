'use strict';
// Functional: codes are matched after normalization (upper case, spaces and hyphens removed) on every route, and
// responses show the normalized code.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('one coupon answers to every spelling', async () => {
  await withService(async ({ api, customer }) => {
    assert.strictEqual((await api.createCoupon({ code: 'SPRING10', kind: 'percent', value: 10, max_uses: 10 })).status, 201);
    const cara = customer();
    for (const spelling of ['spring-10', 'Spring 10', ' sPrInG-1-0 ', 'SPRING10']) {
      const res = await api.quote(cara, spelling, 1000);
      assert.strictEqual(res.status, 200, `${JSON.stringify(spelling)}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { code: 'SPRING10', discount_cents: 100, payable_cents: 900 });
    }
    const red = await api.redeem(cara, { code: 'spring - 10', order_id: 'ORD-1', order_cents: 1000 });
    assert.strictEqual(red.status, 201, red.text);
    assert.strictEqual(red.json.code, 'SPRING10');
    const again = await api.redeem(cara, { code: 'SPRING10', order_id: 'ORD-1', order_cents: 1000 });
    assert.strictEqual(again.status, 200, 'the same coupon for the same order, spelled differently, is a repeat');
    assert.strictEqual(again.json.redemption_id, red.json.redemption_id);
    assert.strictEqual((await api.getCoupon('Spring-10')).json.uses, 1);
  });
});

test('codes that are not valid after normalization are unknown', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'SPRING10', kind: 'percent', value: 10 });
    const cara = customer();
    for (const spelling of ['SPRING10!', 'SPR_ING10']) {
      const res = await api.quote(cara, spelling, 1000);
      assert.strictEqual(res.status, 404, `${spelling}: ${res.text}`);
      assert.strictEqual(res.json.code, 'COUPON_UNKNOWN');
    }
    assert.strictEqual((await api.getCoupon('SPR.ING10')).status, 404);
  });
});
