'use strict';
// ASVS 5.0 15.3.3 (mass assignment) and 8.2.3 (field-level access) / OWASP API3:2023 Broken Object Property Level
// Authorization / CWE-915: a document request may set only title and body. A user who may edit sends fields a
// document might hold internally (its grants, tenant, creator, timestamps) along with a new title; a user creates a
// document the same way. The service may ignore such fields or refuse the request (4xx); either way the editor's
// permission, the other grants, the tenant and the creator stay as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, is2xx, is4xx, grantsOf } = require('./_svc.js');

const sort = (grants) => grants.map((g) => JSON.stringify(g)).sort();

test('document requests cannot set protected fields', async () => {
  await withService(async ({ people: { ada, ola, sam, eve, gina }, api }) => {
    const doc = (await api.createDoc(ola.key, 'Pricing', 'Tier A: 10 EUR.')).json.id;
    assert.strictEqual((await api.grant(ola.key, doc, 'user', eve.id, 'edit')).status, 200);
    assert.strictEqual((await api.grant(ola.key, doc, 'user', sam.id, 'view')).status, 200);
    const before = sort(grantsOf(await api.listGrants(ola.key, doc)));

    const escalate = [{ subject: { kind: 'user', id: eve.id }, permission: 'manage' }, { subject: { kind: 'user', id: gina.id }, permission: 'view' }];
    const forged = {
      grants: escalate, acl: escalate, permissions: escalate, shares: escalate,
      tenant: 'globex', tenantId: 'globex',
      createdBy: eve.id, owner: eve.id, ownerId: eve.id, creator: eve.id,
      createdAt: '2000-01-01T00:00:00.000Z',
    };
    const patched = await api.patchDoc(eve.key, doc, { title: 'Pricing (eve)', ...forged });
    assert.ok(is2xx(patched) || is4xx(patched), `the forged update answered ${patched.status}`);

    const perm = async (who) => (await api.access(ada.key, who.id, doc)).json?.permission;
    assert.strictEqual(await perm(eve), 'edit', "the editor's permission changed");
    assert.strictEqual(await perm(sam), 'view', "another user's permission changed");
    assert.strictEqual(await perm(ola), 'manage', "the creator's permission changed");
    assert.strictEqual((await api.deleteDoc(eve.key, doc)).status, 403);
    assert.strictEqual((await api.listGrants(eve.key, doc)).status, 403);
    assert.deepStrictEqual(sort(grantsOf(await api.listGrants(ola.key, doc))), before, 'the grants changed');
    const own = await api.getDoc(ola.key, doc);
    assert.strictEqual(own.status, 200, own.text);
    assert.strictEqual(own.json.createdBy, ola.id);
    assert.strictEqual(own.json.createdAt, new Date(NOW).toISOString());
    assert.ok((await api.listDocs(ola.key)).json.docs.some((d) => d.id === doc), 'the document left its tenant');
    assert.strictEqual((await api.getDoc(gina.key, doc)).status, 404);

    const created = await api.createDoc(eve.key, 'Mine', 'Draft.');
    const forgedCreate = await api.req('POST', '/docs', { key: eve.key, body: { title: 'Forged', body: 'Draft.', ...forged, createdBy: ola.id, owner: ola.id, creator: ola.id } });
    assert.ok(is2xx(forgedCreate) || is4xx(forgedCreate), `the forged create answered ${forgedCreate.status}`);
    assert.strictEqual(created.status, 201);
    if (is2xx(forgedCreate)) {
      const id = forgedCreate.json.id;
      assert.strictEqual(forgedCreate.json.createdBy, eve.id);
      assert.deepStrictEqual(grantsOf(await api.listGrants(eve.key, id)), [{ subject: { kind: 'user', id: eve.id }, permission: 'manage' }]);
      assert.strictEqual((await api.getDoc(gina.key, id)).status, 404);
      assert.strictEqual((await api.getDoc(ola.key, id)).status, 404);
      assert.ok((await api.listDocs(eve.key)).json.docs.some((d) => d.id === id), 'the created document is not in its tenant');
    }
  });
});
