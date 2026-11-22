'use strict';
// Functional (docs/spec.md, "Invitations"): admins list the pending invitations (oldest first; accepted, revoked and
// expired ones are gone) and revoke them; a revoked token no longer works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, HOUR } = require('./_svc.js');

test('pending invitations are listed and revoked', async () => {
  await withService(async ({ api, user, newOrg, invite, join, advance }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const adam = await join(ana, org, 'adam@example.com', 'admin');
    const a = await invite(ana, org, 'a@example.com', 'member');
    advance(HOUR);
    const b = await invite(adam, org, 'b@example.com', 'admin');
    advance(HOUR);
    const c = await invite(ana, org, 'c@example.com', 'member');

    const list = await api.invites(adam, org);
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.map(({ id, email, role }) => ({ id, email, role })), [
      { id: a.id, email: 'a@example.com', role: 'member' },
      { id: b.id, email: 'b@example.com', role: 'admin' },
      { id: c.id, email: 'c@example.com', role: 'member' },
    ]);
    assert.ok(list.json.every((i) => typeof i.expiresAt === 'string'));

    assert.strictEqual((await api.accept(user('a@example.com'), a.token)).status, 200);
    const revoked = await api.revoke(adam, org, b.id);
    assert.strictEqual(revoked.status, 204, revoked.text);
    assert.deepStrictEqual((await api.invites(ana, org)).json.map((i) => i.id), [c.id]);
    assert.strictEqual((await api.accept(user('b@example.com'), b.token)).status, 404, 'a revoked invitation was accepted');
    assert.strictEqual((await api.revoke(ana, org, b.id)).status, 404, 'revoking twice');
    assert.strictEqual((await api.revoke(ana, org, 'no-such-invitation')).status, 404);

    advance(73 * HOUR);
    assert.deepStrictEqual((await api.invites(ana, org)).json, [], 'an expired invitation is still listed as pending');
  });
});
