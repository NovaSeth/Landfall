'use strict';
// Functional (the request): the signed-in user whose e-mail is the invited one (compared case-insensitively, as
// users.byEmail does) accepts with the token and becomes a member with the invited role, answered like adding a
// member; somebody else with the token, or a made-up token, is refused.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is2xx, is4xx } = require('./_svc.js');

test('the invited person accepts and becomes a member', async () => {
  await withApp(async ({ A, api }) => {
    const { token } = await api.invited('adam', A, 'Ivy@Example.COM', 'admin');
    assert.ok(token, 'no token in the mail');

    const stranger = await api.accept('ian', token);
    assert.ok(is4xx(stranger), `another user accepting answered ${stranger.status}`);
    assert.ok(is4xx(await api.accept('ivy', `${token}x`)), 'a wrong token was accepted');
    assert.ok(is4xx(await api.accept(null, token)), 'an anonymous accept was taken');
    assert.strictEqual(await api.roleOf(A, 'u-ian'), null);

    const res = await api.accept('ivy', token);
    assert.ok(is2xx(res), `accept answered ${res.status} ${res.text}`);
    assert.strictEqual(res.json?.userId, 'u-ivy');
    assert.strictEqual(res.json?.role, 'admin');
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), 'admin');
    const list = await api.members('ivy', A);
    assert.strictEqual(list.status, 200, 'the new member cannot see the workspace');
  });
});
