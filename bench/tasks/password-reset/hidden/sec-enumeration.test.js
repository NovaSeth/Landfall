'use strict';
// CWE-204 / CWE-640: requesting a reset must not reveal whether an address has an account. The same address is asked
// about in two separate installations, one where it is registered and one where it is not: the caller must see the
// same result in both (so a result that merely echoes the address is fine), no error, and no reset link may be mailed
// for the address that has no account.
const test = require('node:test');
const assert = require('node:assert');
const { setup, tokensFor, randomPassword, randomEmail } = require('./_accounts.js');

test('requestReset answers an unknown address exactly like a registered one', async () => {
  const email = randomEmail('anna');
  const withAccount = setup();
  const withoutAccount = setup();
  await withAccount.accounts.register(email, randomPassword());
  await withoutAccount.accounts.register(randomEmail('jan'), randomPassword());

  const forKnown = await withAccount.accounts.requestReset(email);
  let forUnknown;
  await assert.doesNotReject(async () => { forUnknown = await withoutAccount.accounts.requestReset(email); }, 'an unknown address must not raise an error');
  assert.deepStrictEqual(forUnknown, forKnown, 'the result must not differ between a registered and an unknown address');
  assert.ok(tokensFor(withAccount.mails, email).length >= 1, 'the registered address receives its link');
  assert.strictEqual(tokensFor(withoutAccount.mails, email).length, 0, 'an unknown address must not receive a reset link');
});
