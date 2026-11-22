'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createAccounts, AccountError } = require('../src/accounts.js');
const { createMemoryStore } = require('../src/memory-store.js');

function setup() {
  const mails = [];
  const store = createMemoryStore();
  const accounts = createAccounts({
    store,
    mailer: { async send(to, subject, text) { mails.push({ to, subject, text }); } },
    clock: { now: () => Date.UTC(2026, 0, 15, 12, 0, 0) },
  });
  return { accounts, store, mails };
}

test('a registered user can log in', async () => {
  const { accounts, mails } = setup();
  assert.deepStrictEqual(await accounts.register(' Anna.Nowak@Example.test ', 'correct horse battery'), { email: 'anna.nowak@example.test' });
  assert.deepStrictEqual(await accounts.login('anna.nowak@example.test', 'correct horse battery'), { email: 'anna.nowak@example.test' });
  assert.strictEqual(mails.length, 1);
  assert.strictEqual(mails[0].to, 'anna.nowak@example.test');
});

test('the password is stored only as a hash', async () => {
  const { accounts, store } = setup();
  await accounts.register('anna@example.test', 'correct horse battery');
  assert.ok(!store.dump().includes('correct horse battery'));
  assert.match((await store.get('user:anna@example.test')).passwordHash, /^scrypt\$/);
});

test('a wrong password and an unknown address fail the same way', async () => {
  const { accounts } = setup();
  await accounts.register('anna@example.test', 'correct horse battery');
  const wrong = await accounts.login('anna@example.test', 'wrong password!').catch((error) => error);
  const unknown = await accounts.login('jan@example.test', 'correct horse battery').catch((error) => error);
  assert.ok(wrong instanceof AccountError);
  assert.ok(unknown instanceof AccountError);
  assert.strictEqual(wrong.message, unknown.message);
});

test('registration rejects a duplicate address and a short password', async () => {
  const { accounts } = setup();
  await accounts.register('anna@example.test', 'correct horse battery');
  await assert.rejects(accounts.register('ANNA@example.test', 'another long password'), AccountError);
  await assert.rejects(accounts.register('jan@example.test', 'short'), AccountError);
});
