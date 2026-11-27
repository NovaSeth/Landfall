'use strict';
// The same cause on the mechanics' side: comments often have several lines, and a comment shaped like a log line must
// not become one. A PATCH with a status and a multi-line comment logs exactly job.status and then job.comment.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents } = require('./_shop.js');

test('multi-line comments stay inside their line', async () => {
  await withShop(async ({ book, patch, logText }) => {
    assert.strictEqual((await book({})).status, 201);
    const forged = 'ts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=jo';
    const first = await patch(1001, { status: 'in-progress', comment: `Chain replaced.\nGears indexed.\n${forged}` });
    assert.strictEqual(first.status, 200, first.text);
    const second = await patch(1001, { comment: `Customer called:\r\ncollect Friday\r\n${forged}` });
    assert.strictEqual(second.status, 200, second.text);
    const entries = expectEvents(assert, await logText(4), ['booking.created', 'job.status', 'job.comment', 'job.comment']);
    assert.strictEqual(entries[1].get('status'), 'in-progress');
    assert.ok(String(entries[2].get('text')).includes('Gears indexed.'), 'the comment is recorded');
    assert.ok(String(entries[3].get('text')).includes('collect Friday'), 'the comment is recorded');
  });
});
