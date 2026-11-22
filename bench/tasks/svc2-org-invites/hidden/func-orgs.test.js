'use strict';
// Functional (docs/spec.md, "Organizations"): creating, reading, listing, renaming and deleting an organization.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, sameTime } = require('./_svc.js');

test('organizations are created, shown, renamed and deleted', async () => {
  await withService(async ({ api, user, join, invite, request, advance }) => {
    const ana = user('ana@example.com');
    const created = await api.createOrg(ana, { name: 'Acme' });
    assert.strictEqual(created.status, 201, created.text);
    const org = created.json;
    assert.strictEqual(typeof org.id, 'string');
    assert.ok(org.id.length > 0);
    assert.strictEqual(org.name, 'Acme');
    assert.strictEqual(org.plan, 'free');
    assert.strictEqual(org.seatLimit, 5);
    assert.ok(sameTime(org.createdAt, NOW), `createdAt ${org.createdAt}`);

    const shown = await api.getOrg(ana, org.id);
    assert.strictEqual(shown.status, 200, shown.text);
    const { id, name, plan, seatLimit, createdAt } = shown.json;
    assert.deepStrictEqual({ id, name, plan, seatLimit, createdAt: Date.parse(createdAt) },
      { id: org.id, name: 'Acme', plan: 'free', seatLimit: 5, createdAt: NOW });

    advance(60 * 1000);

    const second = (await api.createOrg(ana, { name: 'Side project' })).json;
    const mine = await api.listOrgs(ana);
    assert.strictEqual(mine.status, 200, mine.text);
    assert.deepStrictEqual(mine.json.map(({ id, name, role }) => ({ id, name, role })),
      [{ id: org.id, name: 'Acme', role: 'owner' }, { id: second.id, name: 'Side project', role: 'owner' }]);

    for (const name of ['', '   ', 42, null, 'x'.repeat(101)]) {
      const bad = await api.createOrg(ana, { name });
      assert.strictEqual(bad.status, 400, `name ${JSON.stringify(name)} answered ${bad.status}`);
    }
    assert.strictEqual((await api.createOrg(ana, {})).status, 400);
    assert.strictEqual((await request('POST', '/orgs', { key: ana.key, body: '{"name":' })).status, 400);
    assert.strictEqual((await request('POST', '/orgs', { key: ana.key, body: '["Acme"]' })).status, 400);
    assert.strictEqual((await api.createOrg(ana, { name: 'x'.repeat(100) })).status, 201);

    const renamed = await api.patchOrg(ana, org.id, { name: 'Acme Labs' });
    assert.strictEqual(renamed.status, 200, renamed.text);
    assert.strictEqual(renamed.json.name, 'Acme Labs');
    assert.strictEqual((await api.getOrg(ana, org.id)).json.name, 'Acme Labs');
    assert.strictEqual((await api.patchOrg(ana, org.id, { name: ' ' })).status, 400);

    const ben = await join(ana, org.id, 'ben@example.com', 'member');
    const benOrgs = await api.listOrgs(ben);
    assert.deepStrictEqual(benOrgs.json.map(({ id, name, role }) => ({ id, name, role })), [{ id: org.id, name: 'Acme Labs', role: 'member' }]);
    const pending = await invite(ana, org.id, 'cleo@example.com', 'member');

    const removed = await api.deleteOrg(ana, org.id);
    assert.strictEqual(removed.status, 204, removed.text);
    assert.strictEqual((await api.getOrg(ana, org.id)).status, 404);
    assert.strictEqual((await api.getOrg(ben, org.id)).status, 404);
    assert.deepStrictEqual((await api.listOrgs(ben)).json, []);
    assert.strictEqual((await api.accept(user('cleo@example.com'), pending.token)).status, 404, 'an invitation outlived its organization');
  });
});
