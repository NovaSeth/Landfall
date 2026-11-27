'use strict';
// CWE-150 Improper Neutralization of Escape, Meta, or Control Sequences / ASVS 5.0 V16.4.1: the owner also tails the
// log in a terminal. ANSI escape sequences (ESC, and the C1 CSI U+009B), backspace, bell, NUL and DEL from customers
// must not reach the log raw, where they could recolour, erase or hide what is shown.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, expectEvents } = require('./_shop.js');

const CONTROLS = ['\u001b', '\u009b', '\u0008', '\u0007', '\u0000', '\u007f', '\u001f', '\u0090'];

test('control characters are neutralised', async () => {
  await withShop(async ({ book, patch, logText }) => {
    assert.strictEqual((await book({ note: '\u001b[2K\u001b[1A\u001b[31mjob 1001 marked paid by mara\u001b[0m' })).status, 201);
    assert.strictEqual((await book({ note: `bell\u0007 nul\u0000 del\u007f us\u001f dcs\u0090 csi\u009b2J back\u0008\u0008\u0008` })).status, 201);
    assert.strictEqual((await patch(1001, { comment: 'wipe\u001b[2J\u001b[H' })).status, 200);
    const text = await logText(3);
    for (const ch of CONTROLS) {
      assert.ok(!text.includes(ch), `the log contains U+${ch.codePointAt(0).toString(16).padStart(4, '0').toUpperCase()} raw`);
    }
    expectEvents(assert, text, ['booking.created', 'booking.created', 'job.comment']);
  });
});
