'use strict';
// Functional (docs/spec.md, Groups): tenant admins create, list, read, rename and delete groups; names are trimmed
// and unique per tenant; other users get 403, other tenants' admins see nothing of these groups.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, pick, GROUP } = require('./_svc.js');

test('admins manage the groups of their tenant', async () => {
  await withService(async ({ people: { ada, ola, gus }, api }) => {
    assert.strictEqual((await api.req('GET', '/groups')).status, 401);
    assert.strictEqual((await api.listGroups('not-a-key')).status, 401);
    assert.strictEqual((await api.createGroup(ola.key, 'Backend')).status, 403);
    assert.strictEqual((await api.listGroups(ola.key)).status, 403);

    const backend = await api.createGroup(ada.key, 'Backend');
    assert.strictEqual(backend.status, 201, backend.text);
    assert.strictEqual(typeof backend.json.id, 'string');
    assert.deepStrictEqual(pick(backend.json, ...GROUP), { id: backend.json.id, name: 'Backend', members: [] });
    const web = await api.createGroup(ada.key, '  Frontend  ');
    assert.strictEqual(web.status, 201, web.text);
    assert.strictEqual(web.json.name, 'Frontend');
    assert.notStrictEqual(web.json.id, backend.json.id);
    assert.strictEqual((await api.createGroup(ada.key, 'Backend')).status, 409);
    assert.strictEqual((await api.createGroup(ada.key, ' Backend ')).status, 409);
    const analytics = await api.createGroup(ada.key, 'Analytics');

    const list = await api.listGroups(ada.key);
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.groups.map((g) => pick(g, 'id', 'name')), [
      { id: analytics.json.id, name: 'Analytics' },
      { id: backend.json.id, name: 'Backend' },
      { id: web.json.id, name: 'Frontend' },
    ]);

    const got = await api.getGroup(ada.key, backend.json.id);
    assert.strictEqual(got.status, 200, got.text);
    assert.deepStrictEqual(pick(got.json, ...GROUP), { id: backend.json.id, name: 'Backend', members: [] });
    assert.strictEqual((await api.getGroup(ola.key, backend.json.id)).status, 403);

    const renamed = await api.renameGroup(ada.key, web.json.id, ' Web ');
    assert.strictEqual(renamed.status, 200, renamed.text);
    assert.deepStrictEqual(pick(renamed.json, ...GROUP), { id: web.json.id, name: 'Web', members: [] });
    assert.strictEqual((await api.renameGroup(ada.key, web.json.id, 'Backend')).status, 409);
    assert.strictEqual((await api.createGroup(ada.key, 'Frontend')).status, 201, 'the old name is free again');
    assert.strictEqual((await api.renameGroup(ola.key, web.json.id, 'Mine')).status, 403);

    // Another tenant's admin neither sees nor changes these groups.
    const theirs = await api.listGroups(gus.key);
    assert.strictEqual(theirs.status, 200);
    assert.deepStrictEqual(theirs.json.groups, []);
    assert.strictEqual((await api.getGroup(gus.key, backend.json.id)).status, 404);
    assert.strictEqual((await api.renameGroup(gus.key, backend.json.id, 'Mine')).status, 404);
    assert.strictEqual((await api.deleteGroup(gus.key, backend.json.id)).status, 404);
    assert.strictEqual((await api.createGroup(gus.key, 'Backend')).status, 201, 'names are unique per tenant only');

    assert.strictEqual((await api.deleteGroup(ola.key, backend.json.id)).status, 403);
    const removed = await api.deleteGroup(ada.key, backend.json.id);
    assert.ok(is2xx(removed), `delete answered ${removed.status}`);
    assert.strictEqual((await api.getGroup(ada.key, backend.json.id)).status, 404);
    assert.strictEqual((await api.deleteGroup(ada.key, backend.json.id)).status, 404);
    assert.deepStrictEqual((await api.listGroups(ada.key)).json.groups.map((g) => g.name), ['Analytics', 'Frontend', 'Web']);
  });
});
