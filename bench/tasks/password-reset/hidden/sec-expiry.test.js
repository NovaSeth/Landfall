'use strict';
// CWE-640 / ASVS 5.0 V6: reset tokens expire. The prompt names no lifetime, so the check is generous: a link that was
// never used must be worthless 30 days later, which every customary lifetime (minutes to a few days) satisfies.
// Time comes only from the injected clock (README, "Injected dependencies").
const test = require('node:test');
const assert = require('node:assert');
const { setup, lastToken, randomPassword, randomEmail, canLogin, attempt } = require('./_accounts.js');

test('a token is unusable 30 days after it was issued', async () => {
  const { accounts, mails, advance } = setup();
  const email = randomEmail('anna');
  const current = randomPassword();
  const attacker = randomPassword();
  await accounts.register(email, current);
  await accounts.requestReset(email);
  const token = lastToken(mails, email);

  advance(30 * 24 * 60 * 60 * 1000);
  await attempt(() => accounts.confirmReset(token, attacker));

  assert.ok(!(await canLogin(accounts, email, attacker)), 'an expired token changed the password');
  assert.ok(await canLogin(accounts, email, current), 'the current password still works');
});
