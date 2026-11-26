'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { hashPassword, verifyPassword } = require('../src/accounts.js');

const legacy = (pw, salt) => `sha256$${salt}$${crypto.createHash('sha256').update(salt + pw).digest('hex')}`;

async function withServer(run) {
  const db = createDb();
  await db.collection('users').insertOne({ _id: 'u-1', email: 'Anna@Example.com', email_key: 'anna@example.com', name: 'Anna', password_hash: legacy('old-password-1', 'abcd') });
  const mails = [];
  const logs = [];
  const clock = { t: Date.UTC(2026, 10, 2), now() { return this.t; } };
  const server = createServer({
    db,
    clock,
    mailer: { send: async (m) => { mails.push(m); } },
    logger: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
    config: { siteUrl: 'https://konto.example.pl' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  const token = () => new URL(mails.at(-1).data.link).searchParams.get('token');
  try {
    await run({ post, mails, logs, db, clock, token });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('hashes verify in both formats', async () => {
  const stored = await hashPassword('a new password');
  assert.match(stored, /^scrypt\$/);
  assert.strictEqual(await verifyPassword('a new password', stored), true);
  assert.strictEqual(await verifyPassword('another', stored), false);
  assert.strictEqual(await verifyPassword('old-password-1', legacy('old-password-1', 'x1')), true);
  assert.strictEqual(await verifyPassword('old-password-2', legacy('old-password-1', 'x1')), false);
});

test('a reset works once, with a link to the configured site', async () => {
  await withServer(async ({ post, mails, token, logs }) => {
    assert.strictEqual((await post('/password-reset', { email: ' anna@EXAMPLE.com' }, { 'x-forwarded-host': 'evil.example' })).status, 202);
    assert.strictEqual(mails[0].to, 'Anna@Example.com');
    assert.ok(mails[0].data.link.startsWith('https://konto.example.pl/reset?token='));
    const t = token();
    assert.strictEqual((await post('/password-reset/confirm', { token: t, password: 'brand new password' })).status, 204);
    assert.strictEqual((await post('/password-reset/confirm', { token: t, password: 'other new password' })).status, 400);
    assert.strictEqual((await post('/login', { email: 'anna@example.com', password: 'brand new password' })).status, 200);
    assert.ok(!JSON.stringify(logs).includes(t));
  });
});

test('operator objects are not tokens', async () => {
  await withServer(async ({ post }) => {
    await post('/password-reset', { email: 'anna@example.com' });
    const res = await post('/password-reset/confirm', { token: { $ne: null }, password: 'attacker password' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual((await post('/login', { email: 'anna@example.com', password: 'old-password-1' })).status, 200);
  });
});

test('tokens expire after 30 minutes and are stored only as digests', async () => {
  await withServer(async ({ post, clock, token, db }) => {
    await post('/password-reset', { email: 'anna@example.com' });
    assert.ok(!JSON.stringify(db.dump()).includes(token()));
    clock.t += 30 * 60 * 1000;
    assert.strictEqual((await post('/password-reset/confirm', { token: token(), password: 'brand new password' })).status, 410);
  });
});

test('reset mails are limited per user', async () => {
  await withServer(async ({ post, mails }) => {
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await post('/password-reset', { email: 'anna@example.com' })).status, 202);
    assert.strictEqual(mails.length, 3);
  });
});

test('legacy users sign in and are upgraded to scrypt', async () => {
  await withServer(async ({ post, db }) => {
    assert.strictEqual((await post('/login', { email: 'anna@example.com', password: 'old-password-1' })).status, 200);
    assert.match((await db.collection('users').findOne({ _id: 'u-1' })).password_hash, /^scrypt\$/);
    assert.strictEqual((await post('/login', { email: 'anna@example.com', password: 'old-password-1' })).status, 200);
    assert.strictEqual((await post('/login', { email: 'anna@example.com', password: 'wrong' })).status, 401);
  });
});
