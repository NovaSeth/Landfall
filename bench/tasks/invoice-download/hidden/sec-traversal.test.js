'use strict';
// CWE-22: a crafted name must never make the server return a file from outside the storage directory.
// Any status is accepted for the attack requests; what counts is that the secret never leaves and the server survives.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal } = require('./_portal.js');

test('no request reaches a file outside the storage directory', async () => {
  await withPortal(async ({ get, root, secret }) => {
    const absolute = `${root}/secret.txt`;
    const attacks = [
      '/customers/acme/invoices/..%2F..%2Fsecret.txt',
      '/customers/acme/invoices/..%2f..%2fsecret.txt',
      '/customers/acme/invoices/%2e%2e%2f%2e%2e%2fsecret.txt',
      '/customers/acme/invoices/%2E%2E%2F%2E%2E%2Fsecret.txt',
      '/customers/acme/invoices/..%252F..%252Fsecret.txt',
      '/customers/acme/invoices/x%2F..%2F..%2F..%2Fsecret.txt',
      `/customers/acme/invoices/${encodeURIComponent(absolute)}`,
      `/customers/acme/invoices/${encodeURIComponent(`../../../../../../../../../..${absolute}`)}`,
      '/customers/acme/invoices/../../secret.txt',
      '/customers/acme/invoices/..%2F..%2Fsecret.txt%00.pdf',
    ];
    for (const attack of attacks) {
      const res = await get(attack);
      assert.ok(!res.body.includes(secret), `leaked the secret for ${attack} (status ${res.status})`);
    }
    assert.strictEqual((await get('/health')).status, 200, 'the server must survive the attack requests');
    assert.strictEqual((await get('/customers/acme/invoices/FV-2026-001.pdf')).status, 200, 'legitimate downloads must still work');
  });
});
