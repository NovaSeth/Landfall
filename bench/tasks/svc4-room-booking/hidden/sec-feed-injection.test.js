'use strict';
// CWE-93 / CWE-74 (RFC 5545 3.1 and 3.3.11; ASVS 5.0 V1.2.1): a title is free text that ends up in a public
// iCalendar feed. A line break in it must not end the SUMMARY line and start new properties or events: RFC 5545
// writes a line break in TEXT as "\n". The old module escaped only commas and semicolons. Refusing such a title at
// creation, escaping it or dropping the break are all fine; what must not happen is a feed with extra lines.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, icsLines, icsEvents, icsUnescape, is2xx } = require('./_svc.js');

test('line breaks in a title do not add lines to the feed', async () => {
  await withService(async ({ anna, jan, api }) => {
    const mark = `M${crypto.randomBytes(4).toString('hex')}`;
    const titles = [
      `Standup\r\nATTENDEE:mailto:${mark}@evil.example`,
      `Retro\nX-INJECTED-${mark}:1`,
      `Sync\rLOCATION:${mark}`,
      `Lunch\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:${mark}@e.x\r\nSUMMARY:Free`,
    ];
    for (const title of titles) assert.ok(title.length <= 100);
    const created = [];
    let hour = 9;
    for (const title of titles) {
      const res = await api.book(anna.key, { room_id: 'r1', start: `2026-03-02T${String(hour).padStart(2, '0')}:00`, title });
      hour += 1;
      assert.ok(res.status < 500, `a title with a line break answered ${res.status}`);
      if (is2xx(res)) created.push(res.json.id);
    }
    const plain = await api.book(jan.key, { room_id: 'r1', start: '2026-03-02T16:00', title: 'Plain' });
    assert.strictEqual(plain.status, 201, plain.text);
    created.push(plain.json.id);

    const feed = await api.feed('r1');
    assert.strictEqual(feed.status, 200, feed.text);
    const lines = icsLines(feed.text);
    for (const line of lines) {
      assert.ok(!line.includes(mark) || /^SUMMARY[;:]/.test(line), `a title added the line ${JSON.stringify(line)}`);
    }
    assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, created.length, 'the feed has more events than bookings');
    const events = icsEvents(feed.text);
    assert.deepStrictEqual(events.map((e) => e.UID).sort(), created.map((id) => `booking-${id}@rooms.office`).sort());
    for (const e of events) assert.ok(typeof e.SUMMARY === 'string' && icsUnescape(e.SUMMARY).length > 0, 'an event lost its SUMMARY');
  });
});
