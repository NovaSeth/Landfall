'use strict';
// Functional (docs/spec.md, GET /rooms/:roomId/calendar.ics): the public feed of one room in the documented format,
// CRLF line ends, events ordered by start, UID booking-<id>@rooms.office, floating DTSTART/DTEND, DTSTAMP from the
// clock, commas and semicolons escaped. Long lines may be folded as RFC 5545 allows; the check unfolds them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, icsLines, icsEvents } = require('./_svc.js');

test('the feed lists the room bookings in the documented format', async () => {
  await withService(async ({ anna, jan, api }) => {
    const late = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T11:00', minutes: 60, title: 'Budget, Q3; draft' });
    const early = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T09:00', title: 'Standup' });
    const other = await api.book(jan.key, { room_id: 'r2', start: '2026-03-02T09:00', title: 'Other room' });
    for (const r of [late, early, other]) assert.strictEqual(r.status, 201, r.text);

    const res = await api.feed('r1');
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'] ?? '', /^text\/calendar\s*;\s*charset=utf-8$/i);
    assert.ok(res.text.endsWith('\r\n'), 'the feed ends with CRLF');
    assert.doesNotMatch(res.text.replace(/\r\n/g, ''), /[\r\n]/, 'every line ends with CRLF');

    const lines = icsLines(res.text);
    assert.deepStrictEqual(lines.slice(0, 4), ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Office//Room bookings//EN', 'X-WR-CALNAME:Fjord']);
    assert.strictEqual(lines[lines.length - 1], 'END:VCALENDAR');

    const events = icsEvents(res.text);
    assert.strictEqual(events.length, 2, 'only the bookings of r1');
    const pick = (e) => ({ UID: e.UID, DTSTAMP: e.DTSTAMP, DTSTART: e.DTSTART, DTEND: e.DTEND, SUMMARY: e.SUMMARY });
    assert.deepStrictEqual(events.map(pick), [
      { UID: `booking-${early.json.id}@rooms.office`, DTSTAMP: '20260302T080000Z', DTSTART: '20260302T090000', DTEND: '20260302T093000', SUMMARY: 'Standup' },
      { UID: `booking-${late.json.id}@rooms.office`, DTSTAMP: '20260302T080000Z', DTSTART: '20260302T110000', DTEND: '20260302T120000', SUMMARY: 'Budget\\, Q3\\; draft' },
    ]);
  });
});

test('an empty room has an empty calendar and an unknown room answers 404', async () => {
  await withService(async ({ api }) => {
    const empty = await api.feed('r10');
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(icsLines(empty.text), ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Office//Room bookings//EN', 'X-WR-CALNAME:Summit', 'END:VCALENDAR']);
    const unknown = await api.feed('r3');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.error?.code, 'NOT_FOUND');
  });
});
