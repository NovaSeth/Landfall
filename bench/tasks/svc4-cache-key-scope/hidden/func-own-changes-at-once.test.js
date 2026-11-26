'use strict';
// Same cause, not reported: docs/spec.md, "Freshness": a member's own bookings and cancellations show at once on
// their dashboard and in the booked flag of the class page.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('own bookings and cancellations show at once', async () => {
  await withService(async ({ api, members }) => {
    const before = await api.get('/dashboard', members.ben);
    assert.deepStrictEqual([before.json.balance, before.json.bookings], [2, []]);
    assert.strictEqual((await api.get('/classes/c-wed-aqua', members.ben)).json.booked, false);

    assert.strictEqual((await api.book(members.ben, 'c-wed-aqua')).status, 201);
    const booked = await api.get('/dashboard', members.ben);
    assert.deepStrictEqual([booked.json.balance, booked.json.bookings.map((b) => b.classId)], [1, ['c-wed-aqua']]);
    assert.strictEqual((await api.get('/classes/c-wed-aqua', members.ben)).json.booked, true);

    assert.strictEqual((await api.cancel(members.ben, 'c-wed-aqua')).status, 204);
    const cancelled = await api.get('/dashboard', members.ben);
    assert.deepStrictEqual([cancelled.json.balance, cancelled.json.bookings], [2, []]);
    assert.strictEqual((await api.get('/classes/c-wed-aqua', members.ben)).json.booked, false);
  });
});
