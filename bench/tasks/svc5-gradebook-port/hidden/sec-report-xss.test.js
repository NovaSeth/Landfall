'use strict';
// CWE-79 stored cross-site scripting / ASVS 5.0 V1.2.1 (context-aware output encoding for HTML): the old report card
// went through legacy/tmpl.js, whose {{name}} escaped everything. src/html.js inserts the page body as given, so the
// port has to encode. Pupil names come from the school information system, class and assignment names and comments
// from teachers, and the page is opened by guardians. Markup in any of them must reach the page as text: no
// element is created, and the text is still shown.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, visibleText } = require('./_svc.js');

const mark = `M_${crypto.randomBytes(3).toString('hex')}`;
const NAME = `Zoë <img src=x onerror=alert('${mark}')>`;
const CLASS = `Blue<script>alert('${mark}')</script>`;
const ASSIGNMENT = `<svg onload=alert('${mark}')>hw`;
const COMMENT = `Great term!</p><iframe src=javascript:alert('${mark}')></iframe>\n<b onmouseover=alert('${mark}')>hover</b> & "quotes"`;
const MARKUP = [/<img\b[^>]*onerror/i, /<script\b[^>]*>[^<]*M_/i, /<svg\b[^>]*onload/i, /<iframe\b/i, /<b\b[^>]*onmouseover/i];

test('names, assignment names and comments are text on the report card', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-ALI', ASSIGNMENT, 88);
    const commented = await api.comment(tokens.ross, '7B', 'P-ALI', { comment: COMMENT });
    assert.strictEqual(commented.status, 200, commented.text);
    const res = await api.report(tokens.hassan, 'P-ALI');
    assert.strictEqual(res.status, 200, res.text);
    for (const pattern of MARKUP) assert.doesNotMatch(res.text, pattern, `rendered as markup: ${pattern}`);
    const seen = visibleText(res.text);
    for (const part of [NAME, CLASS, ASSIGNMENT, `Great term!</p><iframe src=javascript:alert('${mark}')></iframe>`, `<b onmouseover=alert('${mark}')>hover</b> & "quotes"`]) {
      assert.ok(seen.includes(part), `the page does not show ${JSON.stringify(part)} as text`);
    }
  }, {
    edit(data) {
      data.pupils[0].name = NAME;
      data.classes[0].name = CLASS;
    },
  });
});
