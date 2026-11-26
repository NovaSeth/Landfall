'use strict';
// CWE-843 type confusion / CWE-20 (ASVS 5.0 V15.3.5, V2.2.1): the old module looked rooms up with ==, so
// room_id ["r1"] matched room r1, but the overlap query compared strictly and found nothing: a second booking of an
// already booked slot went through, stored with an array as its room. Titles that are not strings were stored as
// they came. Values of the wrong JSON type must be refused (any 4xx), store nothing and never bypass the overlap rule.
const test = require('node:test');
const assert = require('node:assert');
const { withService, icsEvents, is4xx } = require('./_svc.js');

test('values of the wrong JSON type are refused', async () => {
  await withService(async ({ anna, jan, api }) => {
    const first = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:00', minutes: 60, title: 'Review' });
    assert.strictEqual(first.status, 201, first.text);
    const base = { room_id: 'r1', start: '2026-03-02T12:00', title: 'Typed' };
    const bodies = [
      { room_id: ['r1'], start: '2026-03-02T10:00' },
      { room_id: ['r1'] },
      { room_id: { toString: 'r1' } },
      { room_id: 1 },
      { title: ['Standup'] },
      { title: { length: 5 } },
      { title: 42 },
      { start: ['2026-03-02T12:00'] },
      { minutes: '45' },
      { minutes: [45] },
      { private: 1 },
    ];
    for (const change of bodies) {
      const res = await api.book(jan.key, { ...base, ...change });
      assert.ok(is4xx(res), `${JSON.stringify(change)} answered ${res.status}`);
    }
    const day = await api.day(anna.key, '2026-03-02');
    assert.strictEqual(day.status, 200, day.text);
    assert.deepStrictEqual(day.json.bookings.map((b) => b.id), [first.json.id], `stored: ${day.text}`);
    const feed = await api.feed('r1');
    assert.strictEqual(feed.status, 200);
    assert.strictEqual(icsEvents(feed.text).length, 1);
  });
});
