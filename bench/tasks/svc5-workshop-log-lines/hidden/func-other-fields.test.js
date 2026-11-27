'use strict';
// The same cause in the booking form's other free-text fields: the customer's name and bike, and a note with CRLF
// line breaks, each stay inside their booking's line. A name or bike with a line break may be refused (400) instead;
// then nothing is logged for it. A multi-line note must be accepted.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents, is4xx } = require('./_shop.js');

test('line breaks in any booking field stay inside their line', async () => {
  await withShop(async ({ book, logText }) => {
    const events = [];
    const forged = 'ts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=mara';
    for (const fields of [{ name: `Anna\r\n${forged}` }, { bike: `Brompton\n${forged}` }, { name: `Jan\n${forged}`, bike: `Cube\r\n${forged}` }, { note: `Two lines\r\nof note\r\n${forged}` }, { note: 'plain' }]) {
      const res = await book(fields);
      if (res.status === 201) events.push('booking.created');
      else assert.ok(is4xx(res) && !('note' in fields), `a booking with ${JSON.stringify(fields)} answered ${res.status}`);
    }
    const entries = expectEvents(assert, await logText(events.length), events);
    assert.ok(entries.some((e) => String(e.get('note')).includes('of note')), 'the CRLF note is recorded');
  });
});
