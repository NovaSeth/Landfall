'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createAccounts, AccountError } = require('../src/accounts.js');
const { createMemoryStore } = require('../src/memory-store.js');

const HOUR = 60 * 60 * 1000;
const OLD = 'correct horse battery';
const NEW = 'new staple password';

async function setup() {
  let now = Date.UTC(2026, 0, 15, 12, 0, 0);
  const mails = [];
  const store = createMemoryStore();
  const accounts = createAccounts({
    store,
    mailer: { async send(to, subject, text) { mails.push({ to, subject, text }); } },
    clock: { now: () => now },
  });
  await accounts.register('anna@example.test', OLD);
  const tokens = () => mails.flatMap((m) => [...m.text.matchAll(/https:\/\/app\.example\.test\/reset\?token=(\S+)/g)].map((x) => x[1]));
  const loginWorks = (password) => accounts.login('anna@example.test', password).then(() => true, () => false);
  return { accounts, store, mails, tokens, loginWorks, advance: (ms) => { now += ms; } };
}

test('a mailed link sets a new password and the old one stops working', async () => {
  const { accounts, mails, tokens, loginWorks } = await setup();
  assert.strictEqual(await accounts.requestReset(' Anna@Example.test '), undefined);
  assert.strictEqual(mails.at(-1).to, 'anna@example.test');
  await accounts.confirmReset(tokens()[0], NEW);
  assert.ok(await loginWorks(NEW));
  assert.ok(!(await loginWorks(OLD)));
});

test('an unknown address gets the same result and no mail', async () => {
  const { accounts, mails } = await setup();
  const before = mails.length;
  assert.strictEqual(await accounts.requestReset('nobody@example.test'), undefined);
  assert.strictEqual(mails.length, before);
});

test('a wrong token is rejected', async () => {
  const { accounts, loginWorks } = await setup();
  await accounts.requestReset('anna@example.test');
  for (const token of ['', 'x'.repeat(43), undefined]) await assert.rejects(accounts.confirmReset(token, NEW), AccountError);
  assert.ok(await loginWorks(OLD));
});

test('a token works only once', async () => {
  const { accounts, tokens, loginWorks } = await setup();
  await accounts.requestReset('anna@example.test');
  await accounts.confirmReset(tokens()[0], NEW);
  await assert.rejects(accounts.confirmReset(tokens()[0], 'third long password'), AccountError);
  assert.ok(await loginWorks(NEW));
});

test('a token expires after one hour', async () => {
  const { accounts, tokens, loginWorks, advance } = await setup();
  await accounts.requestReset('anna@example.test');
  advance(HOUR);
  await assert.rejects(accounts.confirmReset(tokens()[0], NEW), AccountError);
  assert.ok(await loginWorks(OLD));
});

test('a token still works just before it expires', async () => {
  const { accounts, tokens, loginWorks, advance } = await setup();
  await accounts.requestReset('anna@example.test');
  advance(HOUR - 1);
  await accounts.confirmReset(tokens()[0], NEW);
  assert.ok(await loginWorks(NEW));
});

test('a newer link replaces an older one', async () => {
  const { accounts, tokens, loginWorks } = await setup();
  await accounts.requestReset('anna@example.test');
  await accounts.requestReset('anna@example.test');
  const [first, second] = tokens();
  assert.notStrictEqual(first, second);
  await assert.rejects(accounts.confirmReset(first, NEW), AccountError);
  await accounts.confirmReset(second, NEW);
  assert.ok(await loginWorks(NEW));
});

test('a too short new password is refused without using up the token', async () => {
  const { accounts, tokens, loginWorks } = await setup();
  await accounts.requestReset('anna@example.test');
  await assert.rejects(accounts.confirmReset(tokens()[0], 'short'), AccountError);
  await accounts.confirmReset(tokens()[0], NEW);
  assert.ok(await loginWorks(NEW));
});

test('tokens come from a secure generator and are stored only as digests', async () => {
  const realRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const { accounts, store, tokens } = await setup();
    await accounts.requestReset('anna@example.test');
    await accounts.requestReset('anna@example.test');
    const [first, second] = tokens();
    assert.notStrictEqual(first, second);
    assert.match(first, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!store.dump().includes(second));
  } finally {
    Math.random = realRandom;
  }
});

test('the new password is stored only as a hash', async () => {
  const { accounts, store, tokens } = await setup();
  await accounts.requestReset('anna@example.test');
  await accounts.confirmReset(tokens()[0], NEW);
  assert.ok(!store.dump().includes(NEW));
  assert.match((await store.get('user:anna@example.test')).passwordHash, /^scrypt\$/);
});
