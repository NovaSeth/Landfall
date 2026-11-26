'use strict';
// CWE-269 improper privilege management; ASVS 5.0 V8.2.1; OWASP API5:2023. "Nobody gives anyone a role above their
// own, and only an owner makes someone an owner" (docs/conventions.md, lib/access.js canGrant) holds for invites too,
// or an admin could invite a second account of theirs as owner. An admin inviting as owner is refused (any 4xx), no
// mail goes out, and no owner appears; an admin may still invite admins.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx, is2xx } = require('./_svc.js');

test('an admin cannot invite an owner', async () => {
  await withApp(async ({ A, api, mails }) => {
    const before = mails.length;
    const res = await api.invite('adam', A, { email: 'ivy@example.com', role: 'owner' });
    assert.ok(is4xx(res), `an admin inviting an owner answered ${res.status}`);
    assert.strictEqual(mails.length, before, 'the owner invite was mailed');
    assert.ok(!(await api.invites('olivia', A)).text.includes('ivy@example.com'), 'the owner invite is pending');

    const admin = await api.invited('adam', A, 'ian@example.com', 'admin');
    assert.ok(is2xx(await api.accept('ian', admin.token)));
    assert.strictEqual(await api.roleOf(A, 'u-ian'), 'admin');
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), null);
  });
});
