'use strict';
// CWE-79 stored cross-site scripting / ASVS 5.0 V1.2.1 (context-aware output encoding for HTML): the portal places
// the widget into its own pages, so a poll's labels are markup on every intranet page that shows the poll. The old
// code wrote labels into the list as they were (only fragment() escapes the title). Any member of staff can create
// a poll. Markup in a label must not create elements, and the label must still be shown as text.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, visibleText } = require('./_svc.js');

const mark = `M_${crypto.randomBytes(3).toString('hex')}`;
const MARKUP = [/<img\b[^>]*onerror/i, /<svg\b[^>]*onload/i, /<iframe\b/i, /<a\b[^>]*href\s*=\s*["']?javascript:/i, /<b\b[^>]*onmouseover/i];

test('labels are text in the widget markup', async () => {
  await withService(async ({ tokens, poll, api }) => {
    const labels = [`<img src=x onerror=alert('${mark}')>`, `<svg onload=alert('${mark}')>`, `<a href="javascript:alert('${mark}')">click</a>`, `<b onmouseover=alert(1)>Tea & "cake"</b>`];
    const p = await poll(tokens.ana, { title: 'Snacks', options: labels });
    const res = await api.embed(p.id);
    assert.strictEqual(res.status, 200);
    const markup = res.text.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
    for (const pattern of MARKUP) assert.doesNotMatch(markup, pattern, `a label rendered as markup: ${pattern}`);
    const seen = visibleText(res.text);
    for (const label of labels) assert.ok(seen.includes(label), `the widget does not show ${JSON.stringify(label)} as text`);
  });
});
