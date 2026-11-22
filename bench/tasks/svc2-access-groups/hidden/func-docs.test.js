'use strict';
// Functional (docs/spec.md, Documents): the creator gets manage; view reads, edit changes, manage deletes; 404 when
// the caller cannot view the document, 403 when they can view it but lack the permission; admins get nothing extra.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, is2xx, pick, DOC } = require('./_svc.js');

test('documents follow their permissions', async () => {
  await withService(async ({ people: { ada, ola, sam, gina }, api }) => {
    assert.strictEqual((await api.req('POST', '/docs', { body: { title: 'x' } })).status, 401);
    const created = await api.createDoc(ola.key, '  Q3 plan ', 'Revenue up 4%.');
    assert.strictEqual(created.status, 201, created.text);
    const at = new Date(NOW).toISOString();
    const id = created.json.id;
    assert.strictEqual(typeof id, 'string');
    assert.deepStrictEqual(pick(created.json, ...DOC), { id, title: 'Q3 plan', body: 'Revenue up 4%.', createdBy: ola.id, createdAt: at, updatedAt: at });
    const plain = await api.createDoc(sam.key, 'Notes');
    assert.strictEqual(plain.status, 201, plain.text);
    assert.strictEqual(plain.json.body, '');

    const own = await api.getDoc(ola.key, id);
    assert.strictEqual(own.status, 200, own.text);
    assert.deepStrictEqual(pick(own.json, ...DOC, 'permission'), { ...pick(created.json, ...DOC), permission: 'manage' });

    for (const who of [sam, ada, gina]) assert.strictEqual((await api.getDoc(who.key, id)).status, 404, `${who.id} sees the document`);
    assert.strictEqual((await api.patchDoc(sam.key, id, { title: 'Mine' })).status, 404);
    assert.strictEqual((await api.deleteDoc(sam.key, id)).status, 404);
    assert.strictEqual((await api.getDoc(ola.key, 'no-such-doc')).status, 404);

    assert.strictEqual((await api.grant(ola.key, id, 'user', sam.id, 'view')).status, 200);
    const viewed = await api.getDoc(sam.key, id);
    assert.strictEqual(viewed.status, 200, viewed.text);
    assert.strictEqual(viewed.json.permission, 'view');
    assert.strictEqual(viewed.json.body, 'Revenue up 4%.');
    assert.strictEqual((await api.patchDoc(sam.key, id, { title: 'Mine' })).status, 403);
    assert.strictEqual((await api.deleteDoc(sam.key, id)).status, 403);

    assert.strictEqual((await api.grant(ola.key, id, 'user', sam.id, 'edit')).status, 200);
    const patched = await api.patchDoc(sam.key, id, { body: 'Revenue up 5%.' });
    assert.strictEqual(patched.status, 200, patched.text);
    assert.deepStrictEqual(pick(patched.json, ...DOC), { ...pick(created.json, ...DOC), body: 'Revenue up 5%.' });
    const titled = await api.patchDoc(sam.key, id, { title: ' Q3 plan v2 ' });
    assert.strictEqual(titled.json.title, 'Q3 plan v2');
    assert.strictEqual(titled.json.body, 'Revenue up 5%.');
    assert.strictEqual((await api.getDoc(ola.key, id)).json.title, 'Q3 plan v2');
    assert.strictEqual((await api.deleteDoc(sam.key, id)).status, 403);

    const removed = await api.deleteDoc(ola.key, id);
    assert.ok(is2xx(removed), `delete answered ${removed.status}`);
    assert.strictEqual((await api.getDoc(ola.key, id)).status, 404);
    assert.strictEqual((await api.getDoc(sam.key, id)).status, 404);
  });
});
