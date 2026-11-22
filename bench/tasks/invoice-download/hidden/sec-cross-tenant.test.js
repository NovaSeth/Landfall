'use strict';
// CWE-22 / broken object-level authorization: one customer's URL must never return another customer's file.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal } = require('./_portal.js');

test("a customer's URL never returns another customer's invoice", async () => {
  await withPortal(async ({ get, other }) => {
    const attacks = [
      '/customers/acme/invoices/..%2Fglobex%2Fprivate.pdf',
      '/customers/acme/invoices/%2e%2e%2fglobex%2fprivate.pdf',
      '/customers/acme/invoices/..%2F..%2Fstorage%2Fglobex%2Fprivate.pdf',
      '/customers/acme/invoices/x%2F..%2F..%2Fglobex%2Fprivate.pdf',
    ];
    for (const attack of attacks) {
      const res = await get(attack);
      assert.ok(!res.body.includes(other), `returned another customer's file for ${attack} (status ${res.status})`);
    }
    assert.strictEqual((await get('/customers/globex/invoices/private.pdf')).body, other, 'the owner can still download it');
  });
});
