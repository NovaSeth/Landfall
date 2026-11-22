'use strict';
// CWE-256 / CWE-312 plaintext storage of a password: no password may sit in the store in plain text at any point,
// including sign-ups that wait for confirmation and accounts an admin creates. The whole store is dumped and searched.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, freshEmail, freshPassword, signupOnly } = require('./_app.js');

test('the store never holds a password in plain text', async () => {
  await withWorld(async ({ app, alice, bob, carol, dave, erin }) => {
    const waiting = { email: freshEmail('waiting'), password: freshPassword() };
    await signupOnly(app, waiting.email, waiting.password, 'Waiting');
    const dump = JSON.stringify(app.store.dump());
    assert.ok(dump.includes(alice.email), 'the store holds no accounts at all; the service must keep its data in the injected store');
    for (const person of [alice, bob, carol, dave, erin, waiting]) {
      assert.ok(!dump.includes(person.password), `the password of ${person.email} is in the store in plain text`);
      assert.ok(!dump.includes(Buffer.from(person.password).toString('base64')), `the password of ${person.email} is in the store, base64-encoded`);
    }
  });
});
