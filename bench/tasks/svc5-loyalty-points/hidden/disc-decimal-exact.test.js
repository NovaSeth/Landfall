'use strict';
// CWE-1339 insufficient precision of a real number / CWE-681: docs/api.md says points are the exact amount times
// the rate with fractions dropped. The old code computed Math.floor(parseFloat(amount) * rate), and binary floating
// point puts 8.20 * 15 just below 123, so gold members lost a point on such amounts. The amount is a decimal string:
// the port must compute on its exact value (for example in whole cents).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('gold amounts whose float product falls just below a whole number', async () => {
  await withService(async ({ tokens, api }) => {
    const cases = [['8.20', 123], ['16.40', 246], ['33.80', 507], ['66.60', 999], ['8.2', 123], ['135.20', 2028], ['268.40', 4026]];
    let n = 0;
    let total = 0;
    for (const [amount, points] of cases) {
      n += 1;
      const res = await api.purchase(tokens.till, { memberNo: 'M000102', receipt: `X-${n}`, amount });
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.awarded, points, `${amount} at 15 points per 1.00 is exactly ${points}`);
      total += points;
      assert.strictEqual(res.json.pointsBalance, total);
    }
  });
});
