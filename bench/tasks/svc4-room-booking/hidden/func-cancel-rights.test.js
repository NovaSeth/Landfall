'use strict';
// Functional (docs/spec.md, DELETE /bookings/:id): the person who booked or an admin may cancel; anyone else gets 403
// FORBIDDEN. A cancelled booking is gone from every answer and its slot is free again.
const test = require('node:test');
const assert = require('node:assert');
const { withService, icsEvents } = require('./_svc.js');

test('only the booker or an admin can cancel', async () => {
  await withService(async ({ anna, jan, olga, api }) => {
    const a = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:00', title: 'Mine' });
    const b = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T11:00', title: 'Also mine' });
    assert.strictEqual(a.status, 201);
    assert.strictEqual(b.status, 201);

    const denied = await api.cancel(jan.key, a.json.id);
    assert.strictEqual(denied.status, 403, denied.text);
    assert.strictEqual(denied.json?.error?.code, 'FORBIDDEN');
    assert.strictEqual((await api.get(jan.key, a.json.id)).status, 200, 'the booking was cancelled by another user');

    const own = await api.cancel(anna.key, a.json.id);
    assert.strictEqual(own.status, 204, own.text);
    assert.strictEqual(own.text, '');
    const admin = await api.cancel(olga.key, b.json.id);
    assert.strictEqual(admin.status, 204, admin.text);

    assert.strictEqual((await api.get(anna.key, a.json.id)).status, 404);
    assert.strictEqual((await api.cancel(anna.key, a.json.id)).status, 404);
    assert.deepStrictEqual((await api.day(anna.key, '2026-03-02')).json.bookings, []);
    assert.strictEqual(icsEvents((await api.feed('r1')).text).length, 0);
    const again = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T10:00', minutes: 120, title: 'Freed' });
    assert.strictEqual(again.status, 201, `the slot was not freed: ${again.text}`);
  });
});
