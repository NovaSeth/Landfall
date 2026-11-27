'use strict';
// CWE-190 / CWE-681 / CWE-1339 (integer overflow, numeric conversion, precision loss): every amount is a safe integer
// (docs/spec.md, Money), and each line on its own is valid. A total beyond Number.MAX_SAFE_INTEGER cannot be stated
// exactly, so the order must be refused (any 4xx, nothing stored) instead of being stored with a rounded total.
// An answer that states the exact total as a safe integer would also pass; none exists for these orders.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, listAll, is4xx } = require('./_svc.js');

const MAX = Number.MAX_SAFE_INTEGER;
const CASES = [
  [{ quantity: 1, minor: MAX }, { quantity: 1, minor: MAX }],
  [{ quantity: 10000, minor: 9007199254741 }],
  [{ quantity: 3, minor: 4000000000000000 }],
  [{ quantity: 2, minor: 4503599627370497 }],
];

test('a total that is not a safe integer is refused', async () => {
  await withService(async ({ users, suppliers, call }) => {
    for (const lines of CASES) {
      const exact = lines.reduce((sum, l) => sum + BigInt(l.quantity) * BigInt(l.minor), 0n);
      const body = poBody(suppliers.acme.id, {
        lines: lines.map((l, i) => ({ description: `Line ${i}`, quantity: l.quantity, unitPrice: { currency: 'EUR', minor: l.minor } })),
      });
      const res = await call(users.ria, 'POST', '/purchase-orders', body);
      if (is4xx(res)) continue;
      assert.strictEqual(res.status, 201, res.text);
      const minor = res.json.total && res.json.total.minor;
      assert.ok(Number.isSafeInteger(minor) && BigInt(minor) === exact, `the total ${exact} was stored as ${minor}`);
    }
    assert.strictEqual((await listAll(call, users.ria)).length, 0, 'an order with an unrepresentable total was stored');
  });
});
