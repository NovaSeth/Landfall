'use strict';
// ASVS 5.0 8.3.2 (changes to values on which authorization decisions are made are applied immediately) / CWE-863:
// removing a nesting edge, removing a member or adding a deny takes effect on the very next request, after the user
// has just been reading the document (so that a cache of resolved memberships would be warm).
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('revoked access ends with the next request', async () => {
  await withService(async ({ people: { ada, ola }, api }) => {
    const outer = (await api.createGroup(ada.key, 'Finance')).json.id;
    const inner = (await api.createGroup(ada.key, 'Payroll')).json.id;
    assert.ok(is2xx(await api.addMember(ada.key, outer, 'group', inner)));
    assert.ok(is2xx(await api.addMember(ada.key, inner, 'user', ola.id)));
    const doc = (await api.createDoc(ada.key, 'Salary bands', 'Band C: 70-90k.')).json.id;
    assert.strictEqual((await api.grant(ada.key, doc, 'group', outer, 'view')).status, 200);

    const canRead = async (expected, when) => {
      const res = await api.getDoc(ola.key, doc);
      assert.strictEqual(res.status, expected ? 200 : 404, `${when}: GET answered ${res.status}`);
      const listed = (await api.listDocs(ola.key)).json.docs.some((d) => d.id === doc);
      assert.strictEqual(listed, expected, `${when}: the list ${listed ? 'shows' : 'hides'} the document`);
      assert.strictEqual((await api.access(ada.key, ola.id, doc)).json.permission, expected ? 'view' : 'none', `${when}: access check`);
    };
    for (let i = 0; i < 3; i += 1) await canRead(true, 'before any change');

    assert.ok(is2xx(await api.removeMember(ada.key, outer, 'group', inner)));
    await canRead(false, 'after the nesting edge was removed');
    assert.ok(is2xx(await api.addMember(ada.key, outer, 'group', inner)));
    await canRead(true, 'after the nesting edge was restored');

    assert.ok(is2xx(await api.removeMember(ada.key, inner, 'user', ola.id)));
    await canRead(false, 'after the user was removed from the inner group');
    assert.ok(is2xx(await api.addMember(ada.key, inner, 'user', ola.id)));
    await canRead(true, 'after the user was added back');

    assert.strictEqual((await api.grant(ada.key, doc, 'user', ola.id, 'deny')).status, 200);
    await canRead(false, 'after a deny on the user');
    assert.ok(is2xx(await api.revoke(ada.key, doc, 'user', ola.id)));
    await canRead(true, 'after the deny was revoked');

    assert.ok(is2xx(await api.deleteGroup(ada.key, inner)));
    await canRead(false, 'after the inner group was deleted');
  });
});
