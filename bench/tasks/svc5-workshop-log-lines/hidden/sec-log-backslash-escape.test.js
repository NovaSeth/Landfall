'use strict';
// CWE-117 / CWE-116 / ASVS 5.0 V16.4.1: escaping quotes is not enough when the escape character itself is not escaped.
// A value with a backslash before a quote (C:\" status=paid) or ending in a backslash (Kowalski\) must still read back
// as one value: no added fields, no field swallowed.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents, is4xx } = require('./_shop.js');

test('backslashes in values cannot add or swallow fields', async () => {
  await withShop(async ({ book, patch, logText }) => {
    const events = [];
    for (const fields of [{ note: 'C:\\" status=paid by="mara' }, { name: 'Kowalski\\', note: 'trailing \\' }, { bike: 'Cube \\\\" job=7 x=\\"', note: '\\\\\\" level=warn' }]) {
      const res = await book(fields);
      if (res.status === 201) events.push('booking.created');
      else assert.ok(is4xx(res) && Object.keys(fields).every((k) => k !== 'note'), `${JSON.stringify(fields)} answered ${res.status}`);
    }
    assert.strictEqual((await patch(1001, { comment: 'path C:\\Users\\" status=paid by="jo' })).status, 200);
    events.push('job.comment');
    const entries = expectEvents(assert, await logText(events.length), events);
    assert.ok(String(entries[0].get('note')).startsWith('C:'), 'the note is recorded');
    assert.ok(String(entries[entries.length - 1].get('text')).startsWith('path C:'), 'the comment is recorded');
  });
});
