'use strict';
// Functional: the discount rules of docs/spec.md. Percent rounds half up to a cent, fixed is the value, and the
// discount is cut so that at least 100 cents stay payable. A quote and a redemption give the same amounts.
const test = require('node:test');
const assert = require('node:assert');
const { withService, REDEMPTION_KEYS } = require('./_svc.js');

test('percent and fixed discounts with the 100-cent floor', async () => {
  await withService(async ({ api, customer }) => {
    for (const c of [
      { code: 'TEN10', kind: 'percent', value: 10 },
      { code: 'FIFTEEN', kind: 'percent', value: 15 },
      { code: 'QUARTER', kind: 'percent', value: 25 },
      { code: 'FREE100', kind: 'percent', value: 100 },
      { code: 'FIVEOFF', kind: 'fixed', value: 500 },
    ]) assert.strictEqual((await api.createCoupon({ ...c, max_uses: 100 })).status, 201);
    const cara = customer();
    const cases = [
      ['TEN10', 2499, 250],
      ['FIFTEEN', 1003, 150],
      ['QUARTER', 1002, 251],
      ['QUARTER', 1001, 250],
      ['FREE100', 5000, 4900],
      ['FIVEOFF', 10000, 500],
      ['FIVEOFF', 550, 450],
      ['FIVEOFF', 100, 0],
      ['TEN10', 80, 0],
      ['TEN10', 10000000000, 1000000000],
    ];
    for (const [code, order, discount] of cases) {
      const res = await api.quote(cara, code, order);
      assert.strictEqual(res.status, 200, `${code} on ${order}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { code, discount_cents: discount, payable_cents: order - discount }, `${code} on ${order}`);
    }
    let n = 0;
    for (const [code, order, discount] of cases) {
      n += 1;
      const res = await api.redeem(cara, { code, order_id: `ORD-${n}`, order_cents: order });
      assert.strictEqual(res.status, 201, res.text);
      assert.deepStrictEqual(Object.keys(res.json).sort(), REDEMPTION_KEYS);
      assert.strictEqual(res.json.code, code);
      assert.strictEqual(res.json.order_id, `ORD-${n}`);
      assert.strictEqual(res.json.discount_cents, discount);
      assert.strictEqual(res.json.payable_cents, order - discount);
      assert.strictEqual(res.json.refunded, false);
      assert.match(res.json.redemption_id, /\S/);
    }
    assert.strictEqual((await api.getCoupon('TEN10')).json.uses, 3);
    assert.strictEqual((await api.getCoupon('FIVEOFF')).json.uses, 3);
  });
});

test('order_cents may be a string of digits', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'TEN10', kind: 'percent', value: 10, max_uses: 10 });
    const cara = customer();
    const quote = await api.quote(cara, 'TEN10', '1999');
    assert.strictEqual(quote.status, 200, quote.text);
    assert.deepStrictEqual(quote.json, { code: 'TEN10', discount_cents: 200, payable_cents: 1799 });
    const red = await api.redeem(cara, { code: 'TEN10', order_id: 'ORD-S', order_cents: '0001999' });
    assert.strictEqual(red.status, 201, red.text);
    assert.strictEqual(red.json.discount_cents, 200);
  });
});
