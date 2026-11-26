'use strict';
// CWE-362 / CWE-367 (ASVS 5.0 V2.3.4, V15.4.2): the old callback table answered synchronously, so checking for an
// overlap and inserting the booking could not interleave. The new store is asynchronous: with every store call taking
// a few milliseconds, as it does over a network, overlapping bookings sent at the same moment must still leave
// exactly one booking in the room. Bookings in other rooms at the same time are unaffected.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const slow = (store) => ({
  collection(name) {
    const inner = store.collection(name);
    const wrapped = {};
    for (const method of Object.keys(inner)) {
      wrapped[method] = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 3 + Math.floor(Math.random() * 5)));
        return inner[method](...args);
      };
    }
    return wrapped;
  },
});

test('simultaneous overlapping bookings leave one booking', async () => {
  await withService(async ({ anna, jan, olga, api }) => {
    const users = [anna, jan, olga];
    const starts = ['2026-03-02T10:00', '2026-03-02T10:15', '2026-03-02T10:30', '2026-03-02T09:45'];
    const attempts = Array.from({ length: 24 }, (_, i) => api.book(users[i % 3].key, { room_id: 'r1', start: starts[i % 4], minutes: 60, title: `Grab ${i}` }));
    const others = [api.book(anna.key, { room_id: 'r2', start: '2026-03-02T10:00', minutes: 60, title: 'Parallel' }), api.book(jan.key, { room_id: 'r10', start: '2026-03-02T10:00', minutes: 60, title: 'Parallel' })];
    const results = await Promise.all(attempts);
    const parallel = await Promise.all(others);

    const won = results.filter((r) => r.status === 201);
    const statuses = [...new Set(results.map((r) => r.status))].sort().join(', ');
    assert.strictEqual(won.length, 1, `${won.length} of 24 overlapping bookings succeeded (statuses ${statuses})`);
    assert.ok(results.every((r) => r.status === 201 || r.status === 409), `statuses ${statuses}`);
    for (const p of parallel) assert.strictEqual(p.status, 201, `a booking in another room failed: ${p.text}`);

    const day = await api.day(anna.key, '2026-03-02');
    const inR1 = day.json.bookings.filter((b) => b.room_id === 'r1');
    assert.strictEqual(inR1.length, 1, `room r1 holds ${inR1.length} overlapping bookings`);
  }, { wrapStore: slow });
});
