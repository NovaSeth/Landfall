'use strict';
// Functional (docs/spec.md, "Members"): every member sees the member list, with the account's address and the role,
// sorted by joinedAt.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, HOUR, sameTime } = require('./_svc.js');

test('members are listed by joining time', async () => {
  await withService(async ({ api, user, newOrg, invite, advance }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const toBen = await invite(ana, org, 'ben@example.com', 'member');
    const toCleo = await invite(ana, org, 'cleo@example.com', 'admin');
    const cleo = user('cleo@example.com');
    const ben = user('ben@example.com');
    advance(HOUR);
    assert.strictEqual((await api.accept(cleo, toCleo.token)).status, 200);
    advance(2 * HOUR);
    assert.strictEqual((await api.accept(ben, toBen.token)).status, 200);

    for (const viewer of [ana, cleo, ben]) {
      const res = await api.members(viewer, org);
      assert.strictEqual(res.status, 200, res.text);
      assert.deepStrictEqual(res.json.map(({ userId, email, role }) => ({ userId, email, role })), [
        { userId: ana.id, email: 'ana@example.com', role: 'owner' },
        { userId: cleo.id, email: 'cleo@example.com', role: 'admin' },
        { userId: ben.id, email: 'ben@example.com', role: 'member' },
      ]);
      assert.ok(sameTime(res.json[0].joinedAt, NOW));
      assert.ok(sameTime(res.json[1].joinedAt, NOW + HOUR));
      assert.ok(sameTime(res.json[2].joinedAt, NOW + 3 * HOUR));
    }
  });
});
