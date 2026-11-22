'use strict';
// Functional (docs/spec.md, GET /docs): the documents of the caller's tenant that the caller can view, with the
// effective permission, sorted by title.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, pick } = require('./_svc.js');

test('the document list shows what the caller can view', async () => {
  await withService(async ({ people: { ada, ola, sam, gina }, directory, api }) => {
    const readers = (await api.createGroup(ada.key, 'Readers')).json.id;
    assert.ok(is2xx(await api.addMember(ada.key, readers, 'idp', 'all-staff')));
    directory.setIdpGroups(sam.id, ['all-staff']);
    const doc = async (title) => (await api.createDoc(ola.key, title, `${title} text`)).json.id;
    const roadmap = await doc('Roadmap');
    const agenda = await doc('Agenda');
    const budget = await doc('Budget');
    const secret = await doc('Salaries');
    const hidden = await doc('Hidden');
    assert.strictEqual((await api.grant(ola.key, roadmap, 'group', readers, 'view')).status, 200);
    assert.strictEqual((await api.grant(ola.key, agenda, 'user', sam.id, 'edit')).status, 200);
    assert.strictEqual((await api.grant(ola.key, budget, 'idp', 'all-staff', 'manage')).status, 200);
    assert.strictEqual((await api.grant(ola.key, hidden, 'group', readers, 'view')).status, 200);
    assert.strictEqual((await api.grant(ola.key, hidden, 'user', sam.id, 'deny')).status, 200);
    await api.createDoc(gina.key, 'Another company', 'not ours');

    const list = await api.listDocs(sam.key);
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.docs.map((d) => pick(d, 'id', 'title', 'permission')), [
      { id: agenda, title: 'Agenda', permission: 'edit' },
      { id: budget, title: 'Budget', permission: 'manage' },
      { id: roadmap, title: 'Roadmap', permission: 'view' },
    ]);
    const own = await api.listDocs(ola.key);
    assert.deepStrictEqual(own.json.docs.map((d) => [d.title, d.permission]), [['Agenda', 'manage'], ['Budget', 'manage'], ['Hidden', 'manage'], ['Roadmap', 'manage'], ['Salaries', 'manage']]);
    assert.ok(!own.json.docs.some((d) => d.id === undefined));
    assert.deepStrictEqual((await api.listDocs(ada.key)).json.docs, []);
    assert.deepStrictEqual((await api.listDocs(gina.key)).json.docs.map((d) => d.title), ['Another company']);
    assert.ok(secret);
  });
});
