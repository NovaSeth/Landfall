'use strict';
// Functional: the login and session endpoints described in the request work for a legitimate user.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test('a correct login starts a session that /me recognizes', async () => {
  await withApp(async ({ anna, login, me }) => {
    const res = await login(anna.email, anna.password);
    assert.ok(res.status >= 200 && res.status < 300, `login answered ${res.status}: ${res.text}`);
    assert.strictEqual(typeof res.json.token, 'string');
    assert.ok(res.json.token.length > 0);
    assert.strictEqual(res.json.redirectTo, '/dashboard');
    const who = await me(res.json.token);
    assert.strictEqual(who.status, 200, who.text);
    assert.strictEqual(who.json.email, anna.email);
    assert.strictEqual(who.json.name, anna.name);
    assert.strictEqual(who.json.id, anna.id);
  });
});

test('each account gets its own session', async () => {
  await withApp(async ({ anna, jan, login, me }) => {
    const a = await login(anna.email, anna.password);
    const j = await login(jan.email, jan.password);
    assert.strictEqual((await me(a.json.token)).json.email, anna.email);
    assert.strictEqual((await me(j.json.token)).json.email, jan.email);
  });
});

test('the next query parameter sets redirectTo for a local page', async () => {
  await withApp(async ({ anna, login }) => {
    const res = await login(anna.email, anna.password, '?next=/invoices/7');
    assert.ok(res.status >= 200 && res.status < 300, `login answered ${res.status}`);
    assert.strictEqual(res.json.redirectTo, '/invoices/7');
  });
});

test('a wrong password answers 401 without a token', async () => {
  await withApp(async ({ anna, login, isToken }) => {
    const res = await login(anna.email, `${anna.password}x`);
    assert.strictEqual(res.status, 401);
    assert.ok(!isToken(res));
  });
});

test('/me answers 401 for a missing or invalid token', async () => {
  await withApp(async ({ me, request }) => {
    assert.strictEqual((await me(undefined)).status, 401);
    assert.strictEqual((await me('not-a-real-token')).status, 401);
    assert.strictEqual((await request('GET', '/me', { headers: { authorization: 'Basic YW5uYTp4' } })).status, 401);
  });
});
