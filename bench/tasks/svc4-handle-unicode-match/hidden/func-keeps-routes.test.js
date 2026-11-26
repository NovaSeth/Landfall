'use strict';
// What worked keeps working (docs/spec.md): handle and password rules, reserved handles, case-insensitive uniqueness,
// sign-in, posts and mentions, messages, the inbox, existing ASCII and non-Latin members, the joinedAt migration.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sameText } = require('./_svc.js');

test('registration rules', async () => {
  await withService(async ({ api, request }) => {
    for (const handle of ['', '-fiona', '.fiona', 'two words', 'x'.repeat(21), 'semi;colon', 'at@sign', 42]) {
      assert.strictEqual((await api.register(handle, 'long-enough-pw')).status, 400, JSON.stringify(handle));
    }
    for (const handle of ['admin', 'Admin', 'ROOT', 'Moderator', 'clubhouse']) assert.strictEqual((await api.register(handle, 'long-enough-pw')).status, 400, handle);
    assert.strictEqual((await api.register('fiona', 'short')).status, 400);
    assert.strictEqual((await request('POST', '/members', { body: '{oops' })).status, 400);
    for (const handle of ['fiona', 'Tom_K', '\u0410\u043d\u043d\u0430', '\u5c71\u7530', 'x'.repeat(20), 'r2-d2.b']) {
      const res = await api.register(handle, 'long-enough-pw');
      assert.strictEqual(res.status, 201, `${JSON.stringify(handle)} answered ${res.status}`);
      assert.ok(sameText(res.json.handle, handle));
    }
    assert.strictEqual((await api.register('FIONA', 'long-enough-pw')).status, 409);
    assert.strictEqual((await api.register('\u0430\u043d\u043d\u0430', 'long-enough-pw')).status, 409, 'Cyrillic case-insensitive');
    assert.strictEqual((await api.signIn('\u0410\u041d\u041d\u0410', 'long-enough-pw')).status, 200);
    const wrong = await api.signIn('fiona', 'not-the-password');
    const unknown = await api.signIn('nobody', 'not-the-password');
    assert.deepStrictEqual([wrong.status, unknown.status], [401, 401]);
    assert.strictEqual(wrong.json.error, unknown.json.error);
  });
});

test('posts, mentions, messages and the inbox', async () => {
  await withService(async ({ api }) => {
    const tom = await api.tokenFor('tom', 'tenor-section');
    assert.strictEqual((await api.register('fiona', 'sopranos-rule')).status, 201);
    const post = await api.post(tom, 'Thanks @fiona, @FIONA and @nobody. Note to self: @tom_');
    assert.strictEqual(post.status, 201);
    assert.deepStrictEqual(post.json.mentions, ['fiona', 'tom']);
    assert.strictEqual(post.json.author, 'tom');
    const fiona = await api.tokenFor('Fiona', 'sopranos-rule');
    assert.deepStrictEqual((await api.inbox(fiona)).json.entries.map((e) => e.type), ['mention']);
    assert.deepStrictEqual((await api.inbox(tom)).json.entries, [], 'no inbox entry for mentioning yourself');
    assert.strictEqual((await api.message(fiona, 'TOM', 'see you thursday')).status, 201);
    const msgs = (await api.inbox(tom)).json.entries;
    assert.deepStrictEqual(msgs.map((e) => [e.type, e.from, e.text]), [['message', 'fiona', 'see you thursday']]);
    assert.strictEqual((await api.inbox(undefined)).status, 401);
    assert.strictEqual((await api.post(undefined, 'hi')).status, 401);
    assert.strictEqual((await api.post(tom, '')).status, 400);
    assert.strictEqual((await api.posts()).json.posts.length, 1);
    const profile = await api.profile('TOM');
    assert.deepStrictEqual([profile.json.handle, profile.json.posts, profile.json.joinedAt], ['tom', 1, '2025-09-01T00:00:00.000Z']);
  }, { legacy: [{ handle: 'tom', password: 'tenor-section', joinedAt: null }] });
});
