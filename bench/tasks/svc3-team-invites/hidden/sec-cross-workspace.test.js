'use strict';
// CWE-639 authorization bypass through a user-controlled key; ASVS 5.0 V8.4.1, V8.2.2; OWASP API1:2023. An admin of
// workspace B cannot invite into workspace A, see A's invites, or revoke one of A's invites, neither under A's path
// nor by putting A's invite id under B's own path.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test("another workspace's admin cannot touch its invites", async () => {
  await withApp(async ({ A, B, api, mails }) => {
    const { invite, token } = await api.invited('adam', A, 'ivy@example.com', 'member');
    const before = mails.length;
    assert.ok(is4xx(await api.invite('ben', A, { email: 'ian@example.com', role: 'admin' })), 'ben invited into A');
    assert.strictEqual(mails.length, before);
    const list = await api.invites('ben', A);
    assert.ok(is4xx(list) && !list.text.includes('ivy@example.com'), `ben listed A's invites: ${list.status}`);
    assert.ok(is4xx(await api.revoke('ben', A, invite.id)), "ben revoked A's invite under A");
    const viaOwn = await api.revoke('ben', B, invite.id);
    assert.ok(is4xx(viaOwn), `ben revoked A's invite through B: ${viaOwn.status}`);
    assert.ok((await api.invites('adam', A)).json.data.some((i) => i.id === invite.id), "A's invite is gone");
    assert.ok((await api.accept('ivy', token)).status < 300, "A's invite stopped working");
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), 'member');
    assert.strictEqual(await api.roleOf(B, 'u-ivy'), null);
  });
});
