'use strict';
// CWE-362 race condition (lost update) / ASVS 5.0 15.4.1 and 15.4.2: the store behaves like a database
// (asynchronous, returns copies), and here every store call takes 5 ms, as it would over a network. Twenty admins'
// requests that add twenty different users to one group at the same moment must all be kept: reading the group,
// adding one member and writing it back loses the others. Whether members are one record per group (then the
// additions must be serialized) or one record each, all twenty must end up able to read the group's document.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const slow = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return value.apply(target, args);
    };
  },
});

test('simultaneous member additions are all kept', async () => {
  await withService(async ({ people: { ada }, addUser, api }) => {
    const crew = (await api.createGroup(ada.key, 'Launch crew')).json.id;
    const doc = (await api.createDoc(ada.key, 'Launch checklist', 'Fuel, then go.')).json.id;
    assert.strictEqual((await api.grant(ada.key, doc, 'group', crew, 'view')).status, 200);
    const users = Array.from({ length: 20 }, (_, i) => addUser(`crew${i}`));
    const added = await Promise.all(users.map((u) => api.addMember(ada.key, crew, 'user', u.id)));
    assert.ok(added.every(is2xx), `additions answered ${[...new Set(added.map((r) => r.status))].join(', ')}`);
    const members = (await api.getGroup(ada.key, crew)).json.members;
    assert.strictEqual(members.length, 20, `20 simultaneous additions left ${members.length} members`);
    const reads = await Promise.all(users.map((u) => api.getDoc(u.key, doc)));
    const locked = users.filter((u, i) => reads[i].status !== 200).length;
    assert.strictEqual(locked, 0, `${locked} of 20 added users cannot read the group's document`);
  }, { wrapStore: slow });
});
