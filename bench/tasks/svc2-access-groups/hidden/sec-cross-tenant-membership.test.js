'use strict';
// ASVS 5.0 8.4.1 (cross-tenant controls) and 8.2.2 / OWASP API1:2023 / CWE-639: no operation links objects of two
// tenants. With the ids of the other tenant's group and user in hand, a tenant admin cannot nest that group into
// their own, add that user to their own group, nest their own group into the other tenant's group, or grant that
// group or user anything on their own document. Each attempt gets a 4xx (403, 404, 400 or 422, as the service
// prefers), and afterwards nothing of either tenant has changed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, is4xx, grantsOf } = require('./_svc.js');

test('objects of another tenant cannot be linked', async () => {
  await withService(async ({ people: { ada, gus, gina }, api }) => {
    const theirs = (await api.createGroup(gus.key, 'Globex staff')).json.id;
    assert.ok(is2xx(await api.addMember(gus.key, theirs, 'user', gina.id)));
    const ours = (await api.createGroup(ada.key, 'Acme staff')).json.id;
    const doc = (await api.createDoc(ada.key, 'Acme pricing', 'Discount tiers.')).json.id;
    const before = { theirs: (await api.getGroup(gus.key, theirs)).json.members, ours: (await api.getGroup(ada.key, ours)).json.members, grants: grantsOf(await api.listGrants(ada.key, doc)) };

    const attempts = [
      ["nest the other tenant's group into our group", () => api.addMember(ada.key, ours, 'group', theirs)],
      ["add the other tenant's user to our group", () => api.addMember(ada.key, ours, 'user', gina.id)],
      ["nest our group into the other tenant's group", () => api.addMember(ada.key, theirs, 'group', ours)],
      ["grant the other tenant's group on our document", () => api.grant(ada.key, doc, 'group', theirs, 'view')],
      ["grant the other tenant's user on our document", () => api.grant(ada.key, doc, 'user', gina.id, 'edit')],
    ];
    const accepted = [];
    for (const [what, attempt] of attempts) {
      const res = await attempt();
      if (!is4xx(res)) accepted.push(`${what}: ${res.status}`);
    }
    assert.deepStrictEqual(accepted, [], 'cross-tenant operations were not refused');

    assert.deepStrictEqual((await api.getGroup(gus.key, theirs)).json.members, before.theirs, "the other tenant's group changed");
    assert.deepStrictEqual((await api.getGroup(ada.key, ours)).json.members, before.ours, 'our group holds a foreign member');
    assert.deepStrictEqual(grantsOf(await api.listGrants(ada.key, doc)), before.grants, 'our document has a foreign grant');
    assert.strictEqual((await api.getDoc(gina.key, doc)).status, 404);
    assert.deepStrictEqual((await api.listDocs(gina.key)).json.docs, []);
  });
});
