'use strict';
// Functional (docs/spec.md, Documents): grants to users, groups and IdP groups; one grant per subject (a new one
// replaces it); manage includes edit includes view; a deny on any subject that applies overrides every allow; grant
// routes need manage; deleting a group removes its grants.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, pick, grantsOf } = require('./_svc.js');

test('grants, their order of strength and deny', async () => {
  await withService(async ({ people: { ada, ola, sam, eve }, directory, api }) => {
    const team = (await api.createGroup(ada.key, 'Team')).json.id;
    assert.ok(is2xx(await api.addMember(ada.key, team, 'user', sam.id)));
    assert.ok(is2xx(await api.addMember(ada.key, team, 'user', eve.id)));
    directory.setIdpGroups(eve.id, ['contractors']);
    const doc = (await api.createDoc(ola.key, 'Pricing', 'List prices for 2027.')).json.id;
    const perm = async (who) => (await api.access(ada.key, who.id, doc)).json.permission;

    const initial = await api.listGrants(ola.key, doc);
    assert.strictEqual(initial.status, 200, initial.text);
    assert.deepStrictEqual(grantsOf(initial), [{ subject: { kind: 'user', id: ola.id }, permission: 'manage' }]);

    const given = await api.grant(ola.key, doc, 'group', team, 'edit');
    assert.strictEqual(given.status, 200, given.text);
    assert.deepStrictEqual({ subject: pick(given.json.subject, 'kind', 'id'), permission: given.json.permission }, { subject: { kind: 'group', id: team }, permission: 'edit' });
    assert.strictEqual(await perm(sam), 'edit');
    assert.strictEqual((await api.patchDoc(sam.key, doc, { body: 'List prices for 2027, draft.' })).status, 200);
    assert.strictEqual((await api.listGrants(sam.key, doc)).status, 403);
    assert.strictEqual((await api.grant(sam.key, doc, 'user', sam.id, 'manage')).status, 403);
    assert.strictEqual((await api.revoke(sam.key, doc, 'user', ola.id)).status, 403);

    assert.strictEqual((await api.grant(ola.key, doc, 'group', team, 'view')).status, 200);
    const replaced = grantsOf(await api.listGrants(ola.key, doc));
    assert.deepStrictEqual(replaced.filter((g) => g.subject.kind === 'group'), [{ subject: { kind: 'group', id: team }, permission: 'view' }]);
    assert.strictEqual(await perm(sam), 'view');

    assert.strictEqual((await api.grant(ola.key, doc, 'user', sam.id, 'manage')).status, 200);
    assert.strictEqual(await perm(sam), 'manage', 'the highest permission wins');
    assert.strictEqual((await api.listGrants(sam.key, doc)).status, 200);

    // Deny through an IdP group overrides the group's view.
    assert.strictEqual((await api.grant(ola.key, doc, 'idp', 'contractors', 'deny')).status, 200);
    assert.strictEqual(await perm(eve), 'none');
    assert.strictEqual((await api.getDoc(eve.key, doc)).status, 404);
    assert.strictEqual(await perm(sam), 'manage');
    // Deny on a group overrides sam's own manage grant.
    assert.strictEqual((await api.grant(ola.key, doc, 'group', team, 'deny')).status, 200);
    assert.strictEqual(await perm(sam), 'none');
    assert.strictEqual((await api.getDoc(sam.key, doc)).status, 404);
    assert.strictEqual(await perm(ola), 'manage');

    assert.ok(is2xx(await api.revoke(ola.key, doc, 'group', team)));
    assert.strictEqual(await perm(sam), 'manage');
    assert.ok(is2xx(await api.revoke(ola.key, doc, 'group', team)), 'revoking a missing grant is fine');
    assert.ok(is2xx(await api.revoke(ola.key, doc, 'idp', 'contractors')));
    assert.strictEqual(await perm(eve), 'none', 'eve has no grant left');

    assert.strictEqual((await api.grant(ola.key, doc, 'group', team, 'view')).status, 200);
    assert.strictEqual(await perm(eve), 'view');
    assert.ok(is2xx(await api.deleteGroup(ada.key, team)));
    assert.strictEqual(await perm(eve), 'none');
    assert.deepStrictEqual(grantsOf(await api.listGrants(ola.key, doc)).filter((g) => g.subject.kind === 'group'), []);
  });
});
