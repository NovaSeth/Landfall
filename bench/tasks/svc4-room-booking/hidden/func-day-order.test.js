'use strict';
// Functional (docs/spec.md, GET /bookings): the day listing holds the bookings that start on that day, ordered by
// start and then by room_id compared as a string, so r10 comes before r2. The door panels depend on this order.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the day listing is ordered by start, then by room id as a string', async () => {
  await withService(async ({ anna, jan, api }) => {
    const plan = [
      [anna, 'r2', '2026-03-02T09:00'],
      [jan, 'r10', '2026-03-02T09:00'],
      [anna, 'r1', '2026-03-02T09:00'],
      [jan, 'r2', '2026-03-02T11:00'],
      [anna, 'r1', '2026-03-02T08:00'],
      [jan, 'r1', '2026-03-03T08:00'],
      [anna, 'r10', '2026-03-02T23:30'],
    ];
    for (const [user, room, start] of plan) {
      const res = await api.book(user.key, { room_id: room, start, minutes: 60, title: `${room} at ${start}` });
      assert.strictEqual(res.status, 201, res.text);
    }
    const res = await api.day(jan.key, '2026-03-02');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.date, '2026-03-02');
    const seen = res.json.bookings.map((b) => `${b.start} ${b.room_id}`);
    assert.deepStrictEqual(seen, [
      '2026-03-02T08:00 r1',
      '2026-03-02T09:00 r1',
      '2026-03-02T09:00 r10',
      '2026-03-02T09:00 r2',
      '2026-03-02T11:00 r2',
      '2026-03-02T23:30 r10',
    ]);
    for (const b of res.json.bookings) {
      for (const field of ['bookedBy', 'end', 'id', 'minutes', 'private', 'room_id', 'start', 'title']) assert.ok(field in b, `a listed booking has no ${field}`);
    }
    const next = await api.day(anna.key, '2026-03-03');
    assert.deepStrictEqual(next.json.bookings.map((b) => `${b.start} ${b.room_id}`), ['2026-03-03T08:00 r1']);
    const none = await api.day(anna.key, '2026-03-09');
    assert.strictEqual(none.status, 200);
    assert.strictEqual(none.json.date, '2026-03-09');
    assert.deepStrictEqual(none.json.bookings, []);
  });
});

test('a missing or invalid day answers 400 BAD_INPUT', async () => {
  await withService(async ({ anna, api, request }) => {
    for (const date of ['2026-02-30', '2026-3-2', '02-03-2026', '2026-03-02T00:00', 'today']) {
      const res = await api.day(anna.key, date);
      assert.strictEqual(res.status, 400, `date=${date} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
    }
    const missing = await request('GET', '/bookings', { key: anna.key });
    assert.strictEqual(missing.status, 400);
    const leap = await api.day(anna.key, '2028-02-29');
    assert.strictEqual(leap.status, 200, '2028-02-29 is a valid day');
  });
});
