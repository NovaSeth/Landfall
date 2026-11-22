'use strict';
// Functional (docs/spec.md, Access check): GET /access answers a user's effective permission on a document; only
// the tenant's admins may ask; 400 without parameters, 404 for an unknown user or document.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, pick } = require('./_svc.js');

test('admins can ask for anybody effective permission', async () => {
  await withService(async ({ people: { ada, ola, sam, eve, mallory }, api }) => {
    const group = (await api.createGroup(ada.key, 'Editors')).json.id;
    assert.ok(is2xx(await api.addMember(ada.key, group, 'user', eve.id)));
    const doc = (await api.createDoc(ola.key, 'Board minutes', 'Approved.')).json.id;
    assert.strictEqual((await api.grant(ola.key, doc, 'user', sam.id, 'view')).status, 200);
    assert.strictEqual((await api.grant(ola.key, doc, 'group', group, 'edit')).status, 200);

    for (const [who, permission] of [[ola, 'manage'], [eve, 'edit'], [sam, 'view'], [mallory, 'none'], [ada, 'none']]) {
      const res = await api.access(ada.key, who.id, doc);
      assert.strictEqual(res.status, 200, res.text);
      assert.deepStrictEqual(pick(res.json, 'user', 'doc', 'permission'), { user: who.id, doc, permission });
    }
    assert.strictEqual((await api.access(ola.key, sam.id, doc)).status, 403);
    assert.strictEqual((await api.req('GET', `/access?user=${encodeURIComponent(sam.id)}`, { key: ada.key })).status, 400);
    assert.strictEqual((await api.req('GET', `/access?doc=${encodeURIComponent(doc)}`, { key: ada.key })).status, 400);
    assert.strictEqual((await api.access(ada.key, 'nobody-here', doc)).status, 404);
    assert.strictEqual((await api.access(ada.key, sam.id, 'no-such-doc')).status, 404);
  });
});
