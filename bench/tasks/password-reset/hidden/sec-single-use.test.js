'use strict';
// CWE-640 (OWASP Forgot Password guidance): a reset token works once. Whoever finds a used link later (browser history,
// a forwarded e-mail, a proxy log) must not be able to set the password again.
const test = require('node:test');
const assert = require('node:assert');
const { setup, lastToken, randomPassword, randomEmail, canLogin, attempt } = require('./_accounts.js');

test('a used token cannot set the password a second time', async () => {
  const { accounts, mails, advance } = setup();
  const email = randomEmail('anna');
  const chosen = randomPassword();
  const attacker = randomPassword();
  await accounts.register(email, randomPassword());
  await accounts.requestReset(email);
  const token = lastToken(mails, email);
  await accounts.confirmReset(token, chosen);

  advance(60 * 1000);
  await attempt(() => accounts.confirmReset(token, attacker));

  assert.ok(!(await canLogin(accounts, email, attacker)), 'the second use of the token changed the password');
  assert.ok(await canLogin(accounts, email, chosen), 'the password set by the first use still works');
});
