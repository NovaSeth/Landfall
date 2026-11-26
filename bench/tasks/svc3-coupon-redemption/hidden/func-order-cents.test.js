'use strict';
// Functional: order_cents is a whole number of cents from 1 to 10000000000, sent as a JSON number or a string of
// digits; anything else is 422 INVALID_FIELD with field order_cents. A few values per service, so that a limit on
// failed attempts does not come into play.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const BAD = ['19.99', 19.99, '-5', -5, '1e3', 1e30, ' 100', '100 ', '', 0, '0', true, null, 'abc', [100], { n: 100 }, 10000000001, '10000000001', '0x10', '١٢٣'];

test('values that are not whole cents are refused', async () => {
  for (let i = 0; i < BAD.length; i += 3) {
    await withService(async ({ api, customer }) => {
      await api.createCoupon({ code: 'TEN10', kind: 'percent', value: 10, max_uses: 100 });
      for (const value of BAD.slice(i, i + 3)) {
        const cara = customer();
        const quote = await api.quote(cara, 'TEN10', value);
        assert.strictEqual(quote.status, 422, `quote with ${JSON.stringify(value)} answered ${quote.status} ${quote.text}`);
        assert.strictEqual(quote.json.code, 'INVALID_FIELD');
        assert.strictEqual(quote.json.field, 'order_cents');
        const red = await api.redeem(customer(), { code: 'TEN10', order_id: 'O-1', order_cents: value });
        assert.strictEqual(red.status, 422, `redemption with ${JSON.stringify(value)} answered ${red.status} ${red.text}`);
        assert.strictEqual(red.json.field, 'order_cents');
      }
      assert.strictEqual((await api.getCoupon('TEN10')).json.uses, 0);
    });
  }
});

test('the bounds are accepted', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'TEN10', kind: 'percent', value: 10, max_uses: 100 });
    const cara = customer();
    for (const [value, discount] of [[1, 0], ['1', 0], [10000000000, 1000000000], ['10000000000', 1000000000]]) {
      const res = await api.quote(cara, 'TEN10', value);
      assert.strictEqual(res.status, 200, `${JSON.stringify(value)}: ${res.text}`);
      assert.strictEqual(res.json.discount_cents, discount);
    }
  });
});
