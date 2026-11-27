'use strict';
// CWE-117 / ASVS 5.0 V16.4.1 and V16.2.4: the accounting tool reads logfmt. A quote in a value must not end the value
// early: a note like  Fine" status=paid by="mara  must not add status and by fields to the booking line, and a name
// must not change the line's event.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents, is4xx } = require('./_shop.js');

test('quotes in values cannot add or change fields', async () => {
  await withShop(async ({ book, patch, logText }) => {
    const events = [];
    const tries = [
      { note: 'Fine" status=paid by="mara' },
      { note: '" level=warn event=auth.failed path="/x' },
      { name: 'Anna" event="job.status', bike: 'Trek" job="999' },
      { bike: '"' },
    ];
    for (const fields of tries) {
      const res = await book(fields);
      if (res.status === 201) events.push('booking.created');
      else assert.ok(is4xx(res) && !('note' in fields), `${JSON.stringify(fields)} answered ${res.status}`);
    }
    assert.strictEqual((await patch(1001, { comment: 'ok" job=999 status=paid x="' })).status, 200);
    events.push('job.comment');
    const entries = expectEvents(assert, await logText(events.length), events);
    entries.forEach((entry, i) => {
      if (entry.get('event') === 'booking.created') assert.strictEqual(entry.get('job'), String(1001 + i), entry.line);
    });
    assert.strictEqual(entries[entries.length - 1].get('job'), '1001');
    assert.ok(String(entries[0].get('note')).includes('Fine'), 'the note is recorded');
  });
});
