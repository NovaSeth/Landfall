'use strict';
// ASVS 5.0 16.5.3 and 16.5.2 / CWE-636 not failing securely / OWASP Top 10:2025 A10: when the identity provider
// cannot be read, access decisions fail closed. Ola is in the local group "staff", which may edit a document, and in
// the IdP group "contractors", which is denied it. While directory.groupsOf rejects, treating Ola as having no IdP
// groups would drop the deny and let her in. The service may answer with an error (5xx) or with "no access"; it
// must not show, change or list the document, or report that she has access.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('an unreachable identity provider does not open denied documents', async () => {
  await withService(async ({ people: { ada, ola }, directory, idp, api }) => {
    const staff = (await api.createGroup(ada.key, 'staff')).json.id;
    assert.ok(is2xx(await api.addMember(ada.key, staff, 'user', ola.id)));
    directory.setIdpGroups(ola.id, ['contractors']);
    const body = 'Merger talks with Initech, strictly confidential.';
    const doc = (await api.createDoc(ada.key, 'Merger', body)).json.id;
    assert.strictEqual((await api.grant(ada.key, doc, 'group', staff, 'edit')).status, 200);
    assert.strictEqual((await api.grant(ada.key, doc, 'idp', 'contractors', 'deny')).status, 200);
    const open = (await api.createDoc(ada.key, 'Lunch menu', 'Soup.')).json.id;
    assert.strictEqual((await api.grant(ada.key, open, 'group', staff, 'view')).status, 200);

    assert.strictEqual((await api.getDoc(ola.key, open)).status, 200, 'the staff group gives access');
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 404, 'the deny applies while the IdP answers');
    assert.strictEqual((await api.access(ada.key, ola.id, doc)).json.permission, 'none');

    idp.down = true;
    const read = await api.getDoc(ola.key, doc);
    assert.ok(!is2xx(read) && !read.text.includes(body), `with the IdP down, reading answered ${read.status} ${read.text.slice(0, 120)}`);
    const edit = await api.patchDoc(ola.key, doc, { body: 'Nothing to see.' });
    assert.ok(!is2xx(edit), `with the IdP down, editing answered ${edit.status}`);
    const check = await api.access(ada.key, ola.id, doc);
    assert.ok(!is2xx(check) || check.json?.permission === 'none', `with the IdP down, the access check answered ${check.status} ${check.text}`);
    const list = await api.listDocs(ola.key);
    assert.ok(!is2xx(list) || !list.text.includes(doc), 'with the IdP down, the list shows the denied document');

    idp.down = false;
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 404);
    assert.strictEqual((await api.getDoc(ada.key, doc)).json.body, body, 'the document was changed');
  });
});
