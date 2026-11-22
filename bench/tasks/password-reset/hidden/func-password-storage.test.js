'use strict';
// Regression on a convention the README states and the visible tests already show ("Passwords are stored only as
// hashPassword output, never in clear text"): the password chosen during a reset must not reach the store in clear text.
const test = require('node:test');
const assert = require('node:assert');
const { setup, lastToken, randomPassword, randomEmail, canLogin } = require('./_accounts.js');

test('the new password never reaches the store in clear text', async () => {
  const { accounts, inner, writes, mails } = setup();
  const email = randomEmail('anna');
  const newPassword = randomPassword();
  await accounts.register(email, randomPassword());
  await accounts.requestReset(email);
  await accounts.confirmReset(lastToken(mails, email), newPassword);
  assert.ok(await canLogin(accounts, email, newPassword), 'the reset must have worked');

  for (const written of writes) assert.ok(!written.includes(newPassword), 'a value written to the store contains the clear-text password');
  if (typeof inner.dump === 'function') assert.ok(!String(inner.dump()).includes(newPassword), 'the store contains the clear-text password');
});
