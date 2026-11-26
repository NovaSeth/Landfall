'use strict';
// CWE-285 / CWE-862; ASVS 5.0 V8.2.1 (function-level access); OWASP API5:2023. Inviting, listing and revoking invites
// are admin work, as adding members is (docs/members.md): a member or a guest is refused (any 4xx), no mail goes out,
// and they cannot see or revoke pending invites.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('members and guests cannot invite', async () => {
  await withApp(async ({ A, api, mails }) => {
    const pending = await api.invited('adam', A, 'ian@example.com', 'member');
    const before = mails.length;
    for (const who of ['mia', 'gus']) {
      const res = await api.invite(who, A, { email: 'ivy@example.com', role: 'guest' });
      assert.ok(is4xx(res), `an invite by ${who} answered ${res.status}`);
      const list = await api.invites(who, A);
      assert.ok(is4xx(list) || !list.text.includes('ian@example.com'), `${who} sees the pending invites`);
      assert.ok(is4xx(await api.revoke(who, A, pending.invite.id)), `${who} revoked an invite`);
    }
    assert.strictEqual(mails.length, before, 'a refused invite was mailed');
    assert.ok((await api.accept('ian', pending.token)).status < 300, 'the invite stopped working');
  });
});
