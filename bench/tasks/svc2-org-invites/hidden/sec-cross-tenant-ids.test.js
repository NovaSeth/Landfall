'use strict';
// ASVS 5.0 8.4.1 cross-tenant controls / 8.2.2 BOLA, OWASP API1:2023, CWE-639: organizations are separate tenants.
// An admin of organization A who puts organization B's invitation id or member id into A's routes must get a 4xx,
// and B's invitation and member must stay exactly as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("an admin of one organization cannot touch another organization's invitations or members", async () => {
  await withService(async ({ api, user, newOrg, invite, join, roles }) => {
    const ana = user('ana@example.com');
    const bob = user('bob@rival.example');
    const orgA = await newOrg(ana, 'Acme');
    const orgB = await newOrg(bob, 'Rival');
    const mallory = await join(ana, orgA, 'mallory@example.com', 'admin');
    await join(ana, orgA, 'shared@example.com', 'member');
    const dora = await join(bob, orgB, 'dora@rival.example', 'admin'); // member of B only
    const forCarl = await invite(bob, orgB, 'carl@rival.example', 'member');

    const attempts = [
      ['revoke B invitation through A', await api.revoke(mallory, orgA, forCarl.id)],
      ['demote B member through A', await api.patchMember(mallory, orgA, dora.id, { role: 'member' })],
      ['remove B member through A', await api.removeMember(mallory, orgA, dora.id)],
    ];
    for (const [what, res] of attempts) assert.ok(is4xx(res), `${what}: answered ${res.status}`);

    const listA = await api.invites(mallory, orgA);
    assert.ok(!listA.json.some((i) => i.id === forCarl.id), "B's invitation is listed in A");
    assert.ok(!(dora.id in (await roles(mallory, orgA))), "B's member is listed in A");

    assert.strictEqual((await roles(bob, orgB))[dora.id], 'admin', "B's member was changed from A");
    assert.ok((await api.invites(bob, orgB)).json.some((i) => i.id === forCarl.id), "B's invitation is gone");
    const carl = user('carl@rival.example');
    const accepted = await api.accept(carl, forCarl.token);
    assert.strictEqual(accepted.status, 200, `B's invitation no longer works: ${accepted.status}`);
    assert.strictEqual(accepted.json.orgId, orgB);
  });
});
