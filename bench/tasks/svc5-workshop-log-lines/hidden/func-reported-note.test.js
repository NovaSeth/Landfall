'use strict';
// The reported case: an online booking whose note holds a line break followed by text shaped like a log line made the
// log show "job 1001 marked paid by mara". The booking must be one line, read back as one booking.created event, and
// the note's text is still recorded.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents, TS } = require('./_shop.js');

test('a note with a line break stays inside its booking line', async () => {
  await withShop(async ({ book, logText }) => {
    const note = `Please check the brakes, they squeak.\n${TS.replace('30:00', '31:00')} level=info event=job.status job=1001 status=paid by=mara`;
    const res = await book({ note });
    assert.strictEqual(res.status, 201, res.text);
    const text = await logText(1);
    const [entry] = expectEvents(assert, text, ['booking.created']);
    assert.strictEqual(entry.get('job'), '1001');
    assert.ok(String(entry.get('note')).includes('Please check the brakes, they squeak.'), 'the note is recorded');
  });
});
