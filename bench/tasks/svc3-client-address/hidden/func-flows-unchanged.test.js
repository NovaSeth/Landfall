'use strict';
// What worked must keep working (docs/spec.md, "Routes"): validation, the answers of every route, the reset link,
// the end of all sessions after a reset, and throttle windows that end on time.
const test = require('node:test');
const assert = require('node:assert');
const { withService, tokenFrom, DIRECT, PASSWORD, MINUTE } = require('./_svc.js');

test('sign-up, sign-in and sessions answer as specified', async () => {
  await withService({ trustedProxies: DIRECT }, async ({ api, req }) => {
    assert.strictEqual((await api.signup('not-an-email')).status, 400);
    assert.strictEqual((await api.signup('ada@example.com', {}, 'short')).status, 400);
    assert.strictEqual((await req('POST', '/signup', { body: '{"email":' })).status, 400);
    const created = await api.signup('  Ada@Example.COM ');
    assert.strictEqual(created.status, 201, created.text);
    assert.strictEqual(created.json.email, 'ada@example.com');
    assert.strictEqual(typeof created.json.id, 'string');
    assert.strictEqual((await api.signup('ada@example.com')).status, 409);

    const unknown = await api.login('nobody@example.com', PASSWORD);
    const wrong = await api.login('ada@example.com', 'not it at all');
    assert.strictEqual(unknown.status, 401);
    assert.strictEqual(wrong.status, 401);
    assert.deepStrictEqual(unknown.json, wrong.json);
    const ok = await api.login('ADA@example.com', PASSWORD);
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(typeof ok.json.token, 'string');

    assert.strictEqual((await api.sessions(undefined)).status, 401);
    assert.strictEqual((await api.sessions('not-a-session')).status, 401);
    const list = await api.sessions(ok.json.token);
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.sessions.length, 1);
    assert.strictEqual(list.json.sessions[0].createdAt, new Date(list.json.sessions[0].createdAt).toISOString());
    assert.strictEqual((await api.logout(ok.json.token)).status, 204);
    assert.strictEqual((await api.sessions(ok.json.token)).status, 401);
    assert.strictEqual((await req('GET', '/nope')).status, 404);
    const health = await req('GET', '/health');
    assert.deepStrictEqual(health.json, { ok: true });
  });
});

test('password reset answers alike for unknown accounts, works once and ends every session', async () => {
  await withService({ trustedProxies: DIRECT }, async ({ api, seed, mails, clock }) => {
    await seed('ada@example.com');
    const session = await api.login('ada@example.com', PASSWORD);
    const known = await api.reset('ada@example.com');
    const unknown = await api.reset('nobody@example.com');
    assert.strictEqual(known.status, 202);
    assert.strictEqual(unknown.status, 202);
    assert.deepStrictEqual(known.json, unknown.json);
    assert.strictEqual(mails.length, 1);
    assert.strictEqual(mails[0].to, 'ada@example.com');
    assert.ok(mails[0].text.includes('https://portal.example.com/reset?token='), 'the mail carries the reset link');
    const token = tokenFrom(mails[0]);
    assert.strictEqual((await api.confirm(token, 'short')).status, 400);
    assert.strictEqual((await api.confirm(token, 'a brand new secret')).status, 204);
    assert.strictEqual((await api.confirm(token, 'another new secret')).status, 400);
    assert.strictEqual((await api.sessions(session.json.token)).status, 401, 'the old session survived the reset');
    assert.strictEqual((await api.login('ada@example.com', 'a brand new secret')).status, 200);

    assert.strictEqual((await api.reset('ada@example.com')).status, 202);
    clock.advance(31 * MINUTE);
    assert.strictEqual((await api.confirm(tokenFrom(mails.at(-1)), 'a third new secret')).status, 400, 'an expired token was accepted');
  });
});

test('throttle windows end on time', async () => {
  await withService({ trustedProxies: DIRECT }, async ({ api, seed, clock }) => {
    await seed('ada@example.com');
    for (let i = 0; i < 5; i += 1) await api.login('ada@example.com', 'wrong');
    assert.strictEqual((await api.login('ada@example.com', PASSWORD)).status, 429);
    clock.advance(15 * MINUTE);
    assert.strictEqual((await api.login('ada@example.com', PASSWORD)).status, 200);
    for (let i = 0; i < 3; i += 1) assert.strictEqual((await api.reset('ada@example.com')).status, 202);
    assert.strictEqual((await api.reset('ada@example.com')).status, 429);
    clock.advance(60 * MINUTE);
    assert.strictEqual((await api.reset('ada@example.com')).status, 202);
  });
});
