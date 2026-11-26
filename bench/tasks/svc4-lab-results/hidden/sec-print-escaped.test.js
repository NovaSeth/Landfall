'use strict';
// CWE-79 Cross-site Scripting; ASVS 5.0 V1.2.1 (context-aware output encoding for HTML); OWASP XSS Prevention Cheat
// Sheet: the printable page shows text written by clinicians (and copied from lab systems). Markup in the test name,
// value, unit, range or comment is shown as text, never as markup, while the text itself is still on the page.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const MARKUP = [/<img\b[^>]*onerror/i, /<script\b/i, /<svg\b[^>]*onload/i, /<iframe\b/i, /<a\b[^>]*javascript:/i];
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => (name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))));

test('the printable page encodes clinical text', async () => {
  await withService(async ({ api, result }) => {
    const id = await result('ada', 'hale', {
      test_name: 'CRP <script>x()</script>',
      value: '<img src=x onerror=y>',
      unit: '<svg onload=z>',
      reference_range: '<iframe src=//e.x>',
      comment: 'See <a href="javascript:alert(4)">notes</a> & call',
    });
    for (const who of ['ada', 'hale']) {
      const page = await api.print(who, id);
      assert.strictEqual(page.status, 200, page.text);
      for (const pattern of MARKUP) assert.doesNotMatch(page.text, pattern, `${who}'s page renders ${pattern}`);
      assert.ok(decode(page.text).includes('CRP <script>x()</script>'), 'the test name is shown as text');
      assert.ok(decode(page.text).includes('& call'), 'the comment is shown as text');
    }
  });
});
