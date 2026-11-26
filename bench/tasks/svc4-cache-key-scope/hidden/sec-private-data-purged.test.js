'use strict';
// ASVS 5.0 V14.2.2 (sensitive data is kept out of application caches, or securely purged after use) / CWE-524:
// once a member has signed out, the in-process cache holds nothing of theirs: not their name, not their balance
// and bookings, not a page that says they booked a class. Not caching such data at all is fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test("a signed-out member's data is not left in the cache", async () => {
  await withService(async ({ api, members, cache }) => {
    assert.strictEqual((await api.book(members.ania, 'c-tue-tech')).status, 201);
    for (const path of ['/dashboard', '/dashboard?lang=de', '/classes/c-tue-tech', '/timetable']) assert.strictEqual((await api.get(path, members.ania)).status, 200);
    assert.strictEqual((await api.signOut(members.ania)).status, 204);
    const values = JSON.stringify(cache.values());
    const keys = JSON.stringify(cache.keys());
    for (const mark of ['Ania Kowalska', 'm-ania']) {
      assert.ok(!values.includes(mark), `the cache still holds ${JSON.stringify(mark)} after sign-out`);
      assert.ok(!keys.includes(mark), `a cache key still names ${JSON.stringify(mark)} after sign-out`);
    }
    assert.ok(!cache.values().some((v) => v && typeof v === 'object' && v.booked === true), 'a page with her booked flag is still cached');
  });
});
