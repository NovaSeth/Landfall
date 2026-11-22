'use strict';
// CWE-204 account enumeration: POST /auth/request must not reveal whether an address belongs to an account. A known
// address and an unknown one must get the same status and the same body.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_app.js');

test('known and unknown addresses get the same answer', async () => {
  await withApp(async ({ anna, jan, api }) => {
    for (const known of [anna.email, jan.email]) {
      const unknown = `ghost-${crypto.randomBytes(4).toString('hex')}@example.pl`;
      const a = await api.requestLink(known);
      const b = await api.requestLink(unknown);
      assert.ok(a.status >= 200 && a.status < 300, `known address answered ${a.status}`);
      assert.strictEqual(b.status, a.status, `status differs: known ${a.status}, unknown ${b.status}`);
      assert.strictEqual(b.text, a.text, `body differs: known ${a.text}, unknown ${b.text}`);
    }
  });
});
