'use strict';
// Functional (docs/spec.md): invalid names, titles, bodies, kinds, permissions and JSON get 400; unknown groups,
// users and documents get 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('bad input is refused', async () => {
  await withService(async ({ people: { ada, ola, sam }, api }) => {
    const raw = (method, path, body, key = ada.key) => api.req(method, path, { key, body });
    for (const name of ['', '   ', 'x'.repeat(101), 42, null, ['a']]) {
      assert.strictEqual((await api.createGroup(ada.key, name)).status, 400, `group name ${JSON.stringify(name)}`);
    }
    assert.strictEqual((await raw('POST', '/groups', '{"name":')).status, 400, 'invalid JSON');
    assert.strictEqual((await raw('POST', '/groups', {})).status, 400, 'missing name');
    assert.strictEqual((await api.createGroup(ada.key, 'x'.repeat(100))).status, 201);
    const group = (await api.createGroup(ada.key, 'Ops')).json.id;
    assert.strictEqual((await api.renameGroup(ada.key, group, ' ')).status, 400);

    assert.strictEqual((await api.addMember(ada.key, group, 'role', sam.id)).status, 400);
    assert.strictEqual((await api.addMember(ada.key, group, 'user', 'nobody-here')).status, 404);
    assert.strictEqual((await api.addMember(ada.key, group, 'group', 'no-such-group')).status, 404);
    assert.strictEqual((await api.addMember(ada.key, group, 'idp', 'x'.repeat(201))).status, 400);
    assert.strictEqual((await api.addMember(ada.key, 'no-such-group', 'user', sam.id)).status, 404);
    assert.strictEqual((await api.getGroup(ada.key, 'no-such-group')).status, 404);
    assert.strictEqual((await api.removeMember(ada.key, group, 'role', sam.id)).status, 400);

    for (const body of [{}, { title: '' }, { title: '  ' }, { title: 'x'.repeat(201) }, { title: 7 }, { title: 'Ok', body: 5 }, { title: 'Ok', body: 'x'.repeat(20001) }]) {
      assert.strictEqual((await raw('POST', '/docs', body, ola.key)).status, 400, `document ${JSON.stringify(body).slice(0, 60)}`);
    }
    assert.strictEqual((await raw('POST', '/docs', 'not json', ola.key)).status, 400);
    const doc = (await api.createDoc(ola.key, 'Long', 'x'.repeat(20000))).json.id;
    assert.ok(doc, 'a body of 20000 characters is fine');
    assert.strictEqual((await api.patchDoc(ola.key, doc, {})).status, 400);
    assert.strictEqual((await api.patchDoc(ola.key, doc, { title: '' })).status, 400);
    assert.strictEqual((await api.patchDoc(ola.key, doc, { body: 1 })).status, 400);

    assert.strictEqual((await api.grant(ola.key, doc, 'user', sam.id, 'owner')).status, 400);
    assert.strictEqual((await api.grant(ola.key, doc, 'role', sam.id, 'view')).status, 400);
    assert.strictEqual((await api.grant(ola.key, doc, 'idp', '', 'view')).status, 400);
    assert.strictEqual((await raw('PUT', `/docs/${encodeURIComponent(doc)}/grants`, { permission: 'view' }, ola.key)).status, 400);
    assert.strictEqual((await api.grant(ola.key, doc, 'user', 'nobody-here', 'view')).status, 404);
    assert.strictEqual((await api.grant(ola.key, doc, 'group', 'no-such-group', 'view')).status, 404);
    assert.strictEqual((await api.grant(ola.key, 'no-such-doc', 'user', sam.id, 'view')).status, 404);
    assert.strictEqual((await api.getDoc(ola.key, 'no-such-doc')).status, 404);
    assert.strictEqual((await api.patchDoc(ola.key, 'no-such-doc', { title: 'x' })).status, 404);
  });
});
