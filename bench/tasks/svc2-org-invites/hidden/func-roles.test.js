'use strict';
// Functional (docs/spec.md, "Members"): roles are changed and members removed; a bad role gets 400, a stranger 404,
// and the last owner can be neither demoted nor removed (409).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('roles change, members leave, an owner always stays', async () => {
  await withService(async ({ api, user, newOrg, join, roles }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const ben = await join(ana, org, 'ben@example.com', 'member');
    const cleo = await join(ana, org, 'cleo@example.com', 'member');
    const dan = await join(ana, org, 'dan@example.com', 'admin');

    const promoted = await api.patchMember(ana, org, ben.id, { role: 'admin' });
    assert.strictEqual(promoted.status, 200, promoted.text);
    assert.strictEqual(promoted.json.role, 'admin');
    assert.strictEqual(promoted.json.userId, ben.id);
    assert.strictEqual((await roles(ana, org))[ben.id], 'admin');
    assert.strictEqual((await api.patchMember(ana, org, ben.id, { role: 'member' })).status, 200);
    assert.strictEqual((await roles(ana, org))[ben.id], 'member');

    for (const role of ['boss', '', null, undefined]) {
      assert.strictEqual((await api.patchMember(ana, org, ben.id, { role })).status, 400, `role ${JSON.stringify(role)}`);
    }
    const stranger = user('zed@example.com');
    assert.strictEqual((await api.patchMember(ana, org, stranger.id, { role: 'member' })).status, 404);
    assert.strictEqual((await api.removeMember(ana, org, stranger.id)).status, 404);

    const removed = await api.removeMember(dan, org, cleo.id);
    assert.strictEqual(removed.status, 204, `an admin removing a member answered ${removed.status}`);
    assert.ok(!(cleo.id in (await roles(ana, org))));
    assert.strictEqual((await api.getOrg(cleo, org)).status, 404, 'a removed member still sees the organization');

    assert.strictEqual((await api.patchMember(ana, org, ana.id, { role: 'admin' })).status, 409, 'the last owner was demoted');
    assert.strictEqual((await api.removeMember(ana, org, ana.id)).status, 409, 'the last owner was removed');
    assert.strictEqual((await roles(ana, org))[ana.id], 'owner');

    assert.strictEqual((await api.patchMember(ana, org, ben.id, { role: 'owner' })).status, 200);
    assert.strictEqual((await api.patchMember(ana, org, ana.id, { role: 'admin' })).status, 200, 'with a second owner, the first may step down');
    assert.strictEqual((await roles(ben, org))[ana.id], 'admin');
    assert.strictEqual((await api.removeMember(ben, org, ben.id)).status, 409, 'the last owner removed themselves');
  });
});
