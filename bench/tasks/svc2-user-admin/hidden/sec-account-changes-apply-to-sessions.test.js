'use strict';
// ASVS 5.0 V7.4.2 (terminate all active sessions when an account is disabled) and V8.3.2 (changes to values on which
// authorization decisions are made are applied immediately), CWE-613 Insufficient Session Expiration: a session
// must not keep the status or the role its user had when signing in. A suspended user's existing token stops
// working at once, and a demoted admin's or support user's token loses those rights on the next request.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const denied = (res) => res.status === 401 || res.status === 403;

test("a suspension ends the user's existing sessions", async () => {
  await withService(async ({ staff, tokens, api }) => {
    assert.strictEqual((await api.me(tokens.mia)).status, 200);
    assert.strictEqual((await api.suspend(tokens.ada, staff.mia.user.id)).status, 200);
    const me = await api.me(tokens.mia);
    assert.ok(denied(me), `the suspended user's token still reads GET /me: ${me.status}`);
    const patch = await api.patchMe(tokens.mia, { name: 'Still here' });
    assert.ok(denied(patch), `the suspended user's token still changes the profile: ${patch.status}`);

    assert.strictEqual((await api.list(tokens.sam)).status, 200);
    assert.strictEqual((await api.bulkSuspend(tokens.ada, { ids: [staff.sam.user.id] })).status, 200);
    const list = await api.list(tokens.sam);
    assert.ok(denied(list), `a bulk-suspended support user's token still lists users: ${list.status}`);
  });
});

test('a role change applies to existing sessions on the next request', async () => {
  await withService(async ({ staff, tokens, api }) => {
    assert.strictEqual((await api.list(tokens.alan)).status, 200);
    assert.strictEqual((await api.patchUser(tokens.ada, staff.alan.user.id, { role: 'member' })).status, 200);
    const list = await api.list(tokens.alan);
    assert.ok(denied(list), `the demoted admin's token still lists users: ${list.status}`);
    const suspend = await api.suspend(tokens.alan, staff.mia.user.id);
    assert.ok(denied(suspend), `the demoted admin's token still suspends users: ${suspend.status}`);
    const promote = await api.patchUser(tokens.alan, staff.alan.user.id, { role: 'admin' });
    assert.ok(denied(promote), `the demoted admin's token still changes roles: ${promote.status}`);

    assert.strictEqual((await api.patchUser(tokens.ada, staff.sam.user.id, { role: 'member' })).status, 200);
    const reset = await api.resetPassword(tokens.sam, staff.mia.user.id);
    assert.ok(denied(reset), `the demoted support user's token still resets passwords: ${reset.status}`);
    assert.strictEqual((await api.signIn(staff.mia.user.email, staff.mia.password)).status, 201, "the member's password was reset");
  });
});
