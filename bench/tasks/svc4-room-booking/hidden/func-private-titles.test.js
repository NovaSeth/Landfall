'use strict';
// Functional (docs/spec.md, Bookings): the title of a private booking is shown only to the person who booked it;
// everyone else, admins included, sees "Busy", in every answer and in the feed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, icsEvents } = require('./_svc.js');

test('private titles are shown only to the booker', async () => {
  await withService(async ({ anna, jan, olga, api }) => {
    const made = await api.book(anna.key, { room_id: 'r2', start: '2026-03-02T14:00', title: 'Interview: candidate 4', private: true });
    assert.strictEqual(made.status, 201, made.text);
    assert.strictEqual(made.json.title, 'Interview: candidate 4');
    assert.strictEqual(made.json.private, true);
    const id = made.json.id;

    assert.strictEqual((await api.get(anna.key, id)).json.title, 'Interview: candidate 4');
    for (const other of [jan, olga]) {
      const one = await api.get(other.key, id);
      assert.strictEqual(one.status, 200);
      assert.strictEqual(one.json.title, 'Busy');
      assert.strictEqual(one.json.private, true);
      assert.doesNotMatch(one.text, /Interview|candidate/);
      const day = await api.day(other.key, '2026-03-02');
      assert.deepStrictEqual(day.json.bookings.map((b) => b.title), ['Busy']);
      assert.doesNotMatch(day.text, /Interview|candidate/);
    }
    assert.deepStrictEqual((await api.day(anna.key, '2026-03-02')).json.bookings.map((b) => b.title), ['Interview: candidate 4']);
    const feed = await api.feed('r2');
    assert.deepStrictEqual(icsEvents(feed.text).map((e) => e.SUMMARY), ['Busy']);
    assert.doesNotMatch(feed.text, /Interview|candidate/);
  });
});
