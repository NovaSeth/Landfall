'use strict';
// CWE-79 / ASVS 5.0 V1.2.1 (context-aware output encoding) / OWASP XSS Prevention Cheat Sheet: photo names may hold
// any characters but "/", "\" and controls, and a title any at all. On the gallery page they are text: markup in a
// name or title never appears as markup (in element content or breaking out of an attribute), the names and the title
// are still shown, and the links of such photos still work.
const test = require('node:test');
const assert = require('node:assert');
const { withService, htmlDecode, PIXEL } = require('./_svc.js');

const NAMES = ['<img src=x onerror=alert(1)>.jpg', '"><svg onload=alert(2)>.png', "' onmouseover='alert(3)' x='.jpg", '<b onclick=alert(5)>bold.jpg'];
const TITLE = '<script>alert(4)</script> Nowak & "Wiśniewski"';

test('names and titles are text on the gallery page', async () => {
  await withService(async ({ gallery, page, open }) => {
    const url = await gallery('nowak-wedding', TITLE, NAMES.map((name) => ({ name })));
    const { html, links } = await page(url);
    for (const markup of ['<img src=x', '<svg', '<script>', '<b onclick']) {
      assert.ok(!html.includes(markup), `the page holds ${markup} as markup`);
    }
    // Every start tag, with its quoted attribute values left out: what remains are attribute names.
    const tags = [...html.matchAll(/<([a-z]+)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)];
    for (const [, tag, attrs] of tags) {
      const names = attrs.replace(/"[^"]*"|'[^']*'/g, '""');
      assert.ok(!/(^|[\s"'/])on[a-z]+\s*=/i.test(names), `<${tag}> has an event handler attribute: ${attrs.slice(0, 100)}`);
      assert.ok(!['script', 'svg', 'b'].includes(tag.toLowerCase()), `<${tag}> element on the page`);
    }
    const shown = htmlDecode(html.replace(/<[^>]*>/g, ' '));
    assert.ok(shown.includes(TITLE), 'the title is not shown');
    for (const name of NAMES) {
      assert.ok(shown.includes(name), `the name ${name} is not shown`);
      assert.ok(links.p.has(name), `no view link for ${name}`);
      const res = await open(links.p.get(name));
      assert.strictEqual(res.status, 200, `view ${name}: ${res.status}`);
      assert.deepStrictEqual(res.buffer, PIXEL(name));
    }
  });
});
