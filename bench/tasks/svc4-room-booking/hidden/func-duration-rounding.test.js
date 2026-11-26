'use strict';
// Functional (docs/spec.md, POST /bookings): minutes default to 30 and are rounded up to whole 15-minute slots;
// end is start plus the rounded minutes and may fall on the next day.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('minutes are rounded up to 15-minute slots and default to 30', async () => {
  await withService(async ({ anna, api }) => {
    const cases = [
      [1, 15, '2026-03-04T09:15'],
      [15, 15, '2026-03-05T09:15'],
      [16, 30, '2026-03-06T09:30'],
      [44, 45, '2026-03-07T09:45'],
      [470, 480, '2026-03-08T17:00'],
      [480, 480, '2026-03-09T17:00'],
      [undefined, 30, '2026-03-10T09:30'],
    ];
    for (const [given, rounded, end] of cases) {
      const start = `${end.slice(0, 10)}T09:00`;
      const body = { room_id: 'r2', start, title: `len ${given}` };
      if (given !== undefined) body.minutes = given;
      const res = await api.book(anna.key, body);
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.minutes, rounded, `minutes ${given} became ${res.json.minutes}`);
      assert.strictEqual(res.json.end, end, `minutes ${given} ended at ${res.json.end}`);
    }
  });
});

test('a booking may end on the next day', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.book(anna.key, { room_id: 'r1', start: '2026-03-31T23:30', minutes: 50, title: 'Night shift handover' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.end, '2026-04-01T00:30');
    assert.strictEqual(res.json.minutes, 60);
    const clash = await api.book(anna.key, { room_id: 'r1', start: '2026-04-01T00:15', title: 'Too early' });
    assert.strictEqual(clash.status, 409, 'the rounded end is what counts for overlaps');
  });
});
