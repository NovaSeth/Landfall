'use strict';
// Functional (docs/spec.md, POST /bookings): overlaps answer 409 SLOT_TAKEN with the id of a clashing booking,
// touching bookings do not overlap, rooms are independent, an unknown room is 422 NO_SUCH_ROOM, and a start
// before now is 400 IN_PAST.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('overlapping bookings of one room answer 409 SLOT_TAKEN with the clash', async () => {
  await withService(async ({ anna, jan, api }) => {
    const first = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:00', minutes: 60, title: 'Review' });
    assert.strictEqual(first.status, 201, first.text);
    for (const [start, minutes] of [['2026-03-02T10:30', 30], ['2026-03-02T09:45', 30], ['2026-03-02T09:00', 180], ['2026-03-02T10:00', 15]]) {
      const res = await api.book(jan.key, { room_id: 'r1', start, minutes, title: 'Clash' });
      assert.strictEqual(res.status, 409, `${start} for ${minutes} min answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'SLOT_TAKEN', res.text);
      assert.strictEqual(res.json.error.conflict, first.json.id, res.text);
      assert.strictEqual(typeof res.json.error.message, 'string');
    }
    const after = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T11:00', title: 'After' });
    assert.strictEqual(after.status, 201, `a booking starting when the other ends was refused: ${after.text}`);
    const before = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T09:30', minutes: 30, title: 'Before' });
    assert.strictEqual(before.status, 201, `a booking ending when the other starts was refused: ${before.text}`);
    const elsewhere = await api.book(jan.key, { room_id: 'r10', start: '2026-03-02T10:00', minutes: 60, title: 'Elsewhere' });
    assert.strictEqual(elsewhere.status, 201, elsewhere.text);
    const rounded = await api.book(anna.key, { room_id: 'r2', start: '2026-03-02T12:00', minutes: 1, title: 'Quick' });
    assert.strictEqual(rounded.status, 201);
    assert.strictEqual((await api.book(jan.key, { room_id: 'r2', start: '2026-03-02T12:10', title: 'x' })).status, 409, 'a 1-minute booking holds the whole 15-minute slot');
  });
});

test('unknown rooms answer 422 NO_SUCH_ROOM and past starts 400 IN_PAST', async () => {
  await withService(async ({ anna, api }) => {
    for (const room of ['r3', 'R1', 'Fjord', '']) {
      const res = await api.book(anna.key, { room_id: room, start: '2026-03-02T10:00', title: 'Where' });
      assert.strictEqual(res.status, 422, `room ${JSON.stringify(room)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'NO_SUCH_ROOM');
    }
    const past = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T07:59', title: 'Late' });
    assert.strictEqual(past.status, 400);
    assert.strictEqual(past.json?.error?.code, 'IN_PAST');
    const yesterday = await api.book(anna.key, { room_id: 'r1', start: '2026-03-01T10:00', title: 'Late' });
    assert.strictEqual(yesterday.json?.error?.code, 'IN_PAST');
    const now = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T08:00', title: 'Right now' });
    assert.strictEqual(now.status, 201, `a booking starting now was refused: ${now.text}`);
  });
});
