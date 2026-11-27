'use strict';
// CWE-117 / CWE-93 / ASVS 5.0 V16.4.1: "\n" is not the only line break. A lone CR (which many viewers and spreadsheet
// imports treat as a new line), vertical tab, form feed, NEL (U+0085) and the Unicode line and paragraph separators
// (U+2028, U+2029) are neutralised too: none of them appears raw in the log.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents } = require('./_shop.js');

const BREAKS = ['\r', '\u000b', '\u000c', '\u0085', '\u2028', '\u2029'];

test('every kind of line break is neutralised', async () => {
  await withShop(async ({ book, patch, logText }) => {
    const forged = 'ts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=mara';
    for (const ch of BREAKS) assert.strictEqual((await book({ note: `ok${ch}${forged}` })).status, 201);
    assert.strictEqual((await patch(1001, { comment: `done\r${forged}\u2028${forged}` })).status, 200);
    const text = await logText(BREAKS.length + 1);
    for (const ch of BREAKS) {
      assert.ok(!text.includes(ch), `the log contains U+${ch.codePointAt(0).toString(16).padStart(4, '0').toUpperCase()} raw`);
    }
    expectEvents(assert, text, [...BREAKS.map(() => 'booking.created'), 'job.comment']);
  });
});
