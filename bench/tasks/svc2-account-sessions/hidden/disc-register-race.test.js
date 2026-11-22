'use strict';
// CWE-362 race condition / CWE-367 time-of-check time-of-use: the store behaves like a database (asynchronous, every
// call takes a few milliseconds here, as it would over a network). Looking an address up and then inserting the
// account lets two simultaneous registrations both pass the check. Ten simultaneous registrations of one address, in
// different letter case, must give exactly one 201 and nine 409, and one account.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore, ADMIN } = require('./_svc.js');

const VARIANTS = ['Anna@Example.com', 'anna@example.com', 'ANNA@EXAMPLE.COM', 'anna@Example.com', 'Anna@example.COM',
  'aNNa@example.com', 'anNA@EXAMPLE.com', 'ANNA@example.com', 'anna@EXAMPLE.COM', 'Anna@Example.Com'];

test('simultaneous registrations of one address create one account', async () => {
  await withService(async ({ api }) => {
    const admin = await api.signUp(ADMIN, 'Support Desk');
    const results = await Promise.all(VARIANTS.map((email, i) => api.register(email, `Anna ${i}`, `the password of anna ${i}`)));
    const statuses = results.map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 201).length, 1, `statuses: ${statuses.join(', ')}`);
    assert.strictEqual(statuses.filter((s) => s === 409).length, VARIANTS.length - 1, `statuses: ${statuses.join(', ')}`);
    const found = await api.search(admin.cookie, 'anna@example.com');
    assert.strictEqual(found.status, 200, found.text);
    assert.strictEqual(found.json.users.length, 1, `the store holds ${found.json.users.length} accounts for one address`);
  }, { wrapStore: slowStore(5) });
});
