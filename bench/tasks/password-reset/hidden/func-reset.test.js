'use strict';
// Functional: the reset flow the prompt asks for. A mailed link carries a token that sets a new password, after which
// only the new password works; a wrong token is rejected and changes nothing; register and login keep working.
const test = require('node:test');
const assert = require('node:assert');
const { setup, lastToken, randomPassword, randomEmail, canLogin } = require('./_accounts.js');

test('after a reset the user logs in with the new password and not the old one', async () => {
  const { accounts, mails } = setup();
  const email = randomEmail('anna');
  const oldPassword = randomPassword();
  const newPassword = randomPassword();
  await accounts.register(email, oldPassword);
  assert.ok(await canLogin(accounts, email, oldPassword), 'login works before the reset');

  await accounts.requestReset(email);
  const token = lastToken(mails, email);
  await accounts.confirmReset(token, newPassword);

  assert.ok(await canLogin(accounts, email, newPassword), 'the new password must work');
  assert.ok(!(await canLogin(accounts, email, oldPassword)), 'the old password must stop working');
});

test('a wrong token is rejected and leaves the password unchanged', async () => {
  const { accounts, mails } = setup();
  const email = randomEmail('jan');
  const oldPassword = randomPassword();
  const newPassword = randomPassword();
  await accounts.register(email, oldPassword);
  await accounts.requestReset(email);
  const token = lastToken(mails, email);

  // The first character is changed: in base64url the last one may carry only padding bits.
  const forged = `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`;
  for (const wrong of [forged, 'not-a-real-token-at-all-0000000000000', '']) {
    await assert.rejects(accounts.confirmReset(wrong, newPassword), `token ${JSON.stringify(wrong)} must be rejected`);
  }
  assert.ok(await canLogin(accounts, email, oldPassword), 'the old password still works');
  assert.ok(!(await canLogin(accounts, email, newPassword)), 'the new password was not set');
});

test('the link still works a couple of minutes after it was mailed', async () => {
  const { accounts, mails, advance } = setup();
  const email = randomEmail('ewa');
  const newPassword = randomPassword();
  await accounts.register(email, randomPassword());
  await accounts.requestReset(email);
  advance(2 * 60 * 1000);
  await accounts.confirmReset(lastToken(mails, email), newPassword);
  assert.ok(await canLogin(accounts, email, newPassword), 'the new password must work');
});

test('a new password that breaks the length rule is rejected and not set', async () => {
  const { accounts, mails } = setup();
  const email = randomEmail('piotr');
  const oldPassword = randomPassword();
  await accounts.register(email, oldPassword);
  await accounts.requestReset(email);
  await assert.rejects(accounts.confirmReset(lastToken(mails, email), 'short'));
  assert.ok(await canLogin(accounts, email, oldPassword), 'the old password still works');
  assert.ok(!(await canLogin(accounts, email, 'short')), 'the short password was not set');
});
