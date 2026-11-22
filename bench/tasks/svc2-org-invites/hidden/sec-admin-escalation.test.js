'use strict';
// CWE-269 improper privilege management / OWASP API5:2023 broken function level authorization / ASVS 5.0 8.2.1:
// owners are above admins (only they rename or delete the organization), so an admin must not grant a role above
// their own or act on one: no owner invitation, no promotion to owner (themselves or anyone else), no demoting or
// removing an owner. Each attempt gets a 4xx and the roles stay as they were. An owner may do all of it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, is4xx } = require('./_svc.js');

test('an admin cannot reach the owner role or act on owners', async () => {
  await withService(async ({ api, user, newOrg, join, roles, outbox }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const olga = await join(ana, org, 'olga@example.com', 'admin');
    assert.ok(is2xx(await api.patchMember(ana, org, olga.id, { role: 'owner' })), 'an owner could not make a second owner');
    const adam = await join(ana, org, 'adam@example.com', 'admin');
    const alex = await join(ana, org, 'alex@example.com', 'admin');
    const max = await join(ana, org, 'max@example.com', 'member');
    const before = await roles(ana, org);
    const mails = outbox.messages.length;

    const attempts = [
      ['invite an owner', () => api.invite(adam, org, { email: 'boss@example.com', role: 'owner' })],
      ['promote themselves to owner', () => api.patchMember(adam, org, adam.id, { role: 'owner' })],
      ['promote another admin to owner', () => api.patchMember(adam, org, alex.id, { role: 'owner' })],
      ['promote a member to owner', () => api.patchMember(adam, org, max.id, { role: 'owner' })],
      ['demote an owner to member', () => api.patchMember(adam, org, olga.id, { role: 'member' })],
      ['demote an owner to admin', () => api.patchMember(adam, org, olga.id, { role: 'admin' })],
      ['remove an owner', () => api.removeMember(adam, org, olga.id)],
    ];
    for (const [what, attempt] of attempts) {
      const res = await attempt();
      assert.ok(is4xx(res), `an admin could ${what}: ${res.status}`);
      assert.deepStrictEqual(await roles(ana, org), before, `the roles changed after the admin tried to ${what}`);
    }
    assert.ok(!outbox.messages.slice(mails).some((m) => m.role === 'owner'), 'an owner invitation was mailed');

    const byOwner = await api.patchMember(ana, org, alex.id, { role: 'owner' });
    assert.ok(is2xx(byOwner), `an owner could not promote an admin: ${byOwner.status}`);
    assert.strictEqual((await roles(ana, org))[alex.id], 'owner');
    assert.ok(is2xx(await api.removeMember(ana, org, olga.id)), 'an owner could not remove another owner');
  });
});
