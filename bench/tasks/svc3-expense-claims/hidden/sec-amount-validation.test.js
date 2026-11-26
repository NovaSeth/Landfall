'use strict';
// CWE-20 / CWE-1284 improper validation of specified quantity; CWE-190; ASVS 5.0 V2.2.1 (positive validation against
// allowed ranges). A line amount is a positive whole number of cents: negative, zero, fractional, string and
// non-safe-integer amounts are refused, and so is a claim whose total would leave the range in which integers are
// exact (two lines of Number.MAX_SAFE_INTEGER cents). Refusals are 4xx; nothing is stored.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('line amounts must be positive whole cents', async () => {
  await withApp(async ({ api, line }) => {
    const bad = [-5000, 0, -0, 12.5, '1250', 1e21, 2 ** 53 + 2, null, true];
    for (const amountCents of bad) {
      const res = await api.create('eva', { title: 'Amounts', lines: [line(), line({ amountCents })] });
      assert.ok(is4xx(res), `amountCents ${JSON.stringify(amountCents)} answered ${res.status}`);
    }
    const huge = await api.create('eva', { title: 'Huge', lines: [line({ amountCents: Number.MAX_SAFE_INTEGER }), line({ amountCents: Number.MAX_SAFE_INTEGER })] });
    assert.ok(is4xx(huge), `a total beyond the safe integer range answered ${huge.status} with totalCents ${huge.json?.totalCents}`);
    assert.strictEqual((await api.list('eva')).json.total, 0, 'a claim with an invalid amount was stored');

    const id = await api.claim('eva');
    const edit = await api.edit('eva', id, { lines: [line({ amountCents: -100000 })] });
    assert.ok(is4xx(edit), `editing in a negative amount answered ${edit.status}`);
    assert.strictEqual((await api.get('eva', id)).json.totalCents, 4200);
  });
});
