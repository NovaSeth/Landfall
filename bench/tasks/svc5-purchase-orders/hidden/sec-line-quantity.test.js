'use strict';
// CWE-20 / CWE-1284 / ASVS 5.0 V2.2.1 (business limits on input): a quantity is a count of things bought, a positive
// whole number. A negative or zero quantity would lower an order's total below what is bought (a "credit" line that
// slips a larger order under an approver's radar), and a fractional one makes amounts that are not whole cents.
// Such lines are refused (any 4xx) and nothing is stored, on create and on edit.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, TOTAL, listAll, is4xx } = require('./_svc.js');

const BAD = [-3, 0, 1.5, 0.001, -0, null, 'many', [2], { n: 2 }];
const line = (quantity) => ({ description: 'Refund of chairs', quantity, unitPrice: { currency: 'EUR', minor: 12900 } });

test('quantities are positive whole numbers', async () => {
  await withService(async ({ users, suppliers, call }) => {
    for (const quantity of BAD) {
      const base = poBody(suppliers.acme.id);
      const res = await call(users.ria, 'POST', '/purchase-orders', { ...base, lines: [base.lines[0], line(quantity)] });
      assert.ok(is4xx(res), `quantity ${JSON.stringify(quantity)} answered ${res.status}: ${res.text.slice(0, 200)}`);
    }
    assert.strictEqual((await listAll(call, users.ria)).length, 0, 'an order with a bad quantity was stored');

    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/purchase-orders/${encodeURIComponent(created.json.id)}`;
    for (const quantity of [-10, 0, 2.5]) {
      const res = await call(users.ria, 'PATCH', path, { lines: [line(quantity)] });
      assert.ok(is4xx(res), `editing to quantity ${quantity} answered ${res.status}`);
    }
    const after = await call(users.ria, 'GET', path);
    assert.deepStrictEqual(after.json.total, TOTAL, 'a bad edit changed the order');
  });
});
