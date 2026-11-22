'use strict';
// Functional (docs/spec.md, Groups): members of kind user, group and idp; a user belongs to a group directly, through
// one of their IdP groups, or through a chain of nested groups; members are listed in the order they were added;
// removing a member or deleting a nested group takes it out.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, pick } = require('./_svc.js');

test('nested groups and IdP groups give their members access', async () => {
  await withService(async ({ people: { ada, ola, sam, eve }, directory, api }) => {
    const group = async (name) => (await api.createGroup(ada.key, name)).json.id;
    const eng = await group('Engineering');
    const backend = await group('Backend');
    const platform = await group('Platform');
    const sre = await group('SRE');
    const add = async (g, kind, id) => {
      const res = await api.addMember(ada.key, g, kind, id);
      assert.ok(is2xx(res), `adding ${kind} ${id} answered ${res.status} ${res.text}`);
    };
    await add(eng, 'group', backend);
    await add(backend, 'group', platform);
    await add(backend, 'group', sre);
    await add(platform, 'user', ola.id);
    await add(sre, 'idp', 'okta SRE/on-call');
    directory.setIdpGroups(sam.id, ['okta SRE/on-call', 'everyone']);

    assert.strictEqual((await api.addMember(ola.key, eng, 'user', ola.id)).status, 403);
    assert.ok(is2xx(await api.addMember(ada.key, backend, 'group', platform)), 'adding a member twice is fine');
    const listed = await api.getGroup(ada.key, backend);
    assert.strictEqual(listed.status, 200, listed.text);
    assert.deepStrictEqual(listed.json.members.map((m) => pick(m, 'kind', 'id')), [{ kind: 'group', id: platform }, { kind: 'group', id: sre }]);
    assert.deepStrictEqual((await api.getGroup(ada.key, sre)).json.members.map((m) => pick(m, 'kind', 'id')), [{ kind: 'idp', id: 'okta SRE/on-call' }]);

    const doc = (await api.createDoc(ada.key, 'Runbook', 'Restart the queue first.')).json.id;
    assert.strictEqual((await api.grant(ada.key, doc, 'group', eng, 'view')).status, 200);
    for (const [who, expected] of [[ola, 200], [sam, 200], [eve, 404]]) {
      const res = await api.getDoc(who.key, doc);
      assert.strictEqual(res.status, expected, `${who.id}: ${res.text}`);
    }
    assert.strictEqual((await api.access(ada.key, sam.id, doc)).json.permission, 'view');

    assert.ok(is2xx(await api.removeMember(ada.key, platform, 'user', ola.id)));
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 404, 'a removed member keeps access');
    assert.ok(is2xx(await api.removeMember(ada.key, platform, 'user', ola.id)), 'removing a non-member is fine');
    await add(platform, 'user', ola.id);
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 200);

    assert.ok(is2xx(await api.deleteGroup(ada.key, platform)));
    assert.deepStrictEqual((await api.getGroup(ada.key, backend)).json.members.map((m) => pick(m, 'kind', 'id')), [{ kind: 'group', id: sre }]);
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 404, 'a deleted group still gives access');
    assert.strictEqual((await api.getDoc(sam.key, doc)).status, 200, 'the IdP path is unaffected');
  });
});
