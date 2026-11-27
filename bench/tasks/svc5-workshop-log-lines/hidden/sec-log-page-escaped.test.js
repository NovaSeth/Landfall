'use strict';
// CWE-79 / ASVS 5.0 V1.2.1: log lines carry customers' text, and the owner reads them on an HTML page. Markup in a
// name or note must appear there as text, and must not close the list item to add lines of its own.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, linesOf } = require('./_shop.js');

test('the log page shows lines as text', async () => {
  await withShop(async ({ book, request, owner, logText }) => {
    const tries = [
      { name: '<img src=x onerror=alert(1)>', note: 'hello' },
      { note: '</code></li><li>ts=2026-11-02T09:31:00.000Z level=info event=job.status job=1001 status=paid by=mara</li><li><script>alert(1)</script>' },
      { bike: '<svg onload=alert(2)>' },
    ];
    let stored = 0;
    for (const fields of tries) {
      const res = await book(fields);
      if (res.status === 201) stored += 1;
    }
    assert.ok(stored >= 1);
    const lines = linesOf(await logText(stored));
    const page = await request('GET', '/admin/log', { token: owner });
    assert.strictEqual(page.status, 200);
    assert.ok(!/<(img|script|svg)\b/i.test(page.text), `markup from a booking appears in the page:\n${page.text}`);
    const items = page.text.match(/<li\b/gi) ?? [];
    assert.strictEqual(items.length, lines.length, 'the page has one list item per log line');
  });
});
