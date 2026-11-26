'use strict';
// CWE-79 stored XSS: once texts are kept as typed, the public event page must encode the title where it writes it
// (the heading and the <title> element), so markup in a title is shown as text and never becomes an element.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, injected } = require('./_svc.js');

test('markup in a title is shown as text on the page', async () => {
  await withService(async ({ ola, api }) => {
    const m = marker();
    const titles = [
      `Quiz <img src=x onerror=alert('${m}')>`,
      `Deal<script>alert('${m}')</script>`,
      `<svg/onload=alert('${m}')>Offer`,
      `Night</title><script>alert('${m}')</script>`,
      `<iframe src="javascript:alert('${m}')"></iframe>`,
    ];
    for (const title of titles) {
      const created = await api.create(ola.key, eventBody({ title }));
      assert.strictEqual(created.status, 201, created.text);
      const page = await api.page(created.json.id);
      assert.strictEqual(page.status, 200);
      const doc = parseHtml(page.text);
      assert.deepStrictEqual(injected(doc, m), [], `title ${JSON.stringify(title)} became markup`);
      assert.ok(doc.text.includes(title), `title ${JSON.stringify(title)} is not shown as text`);
      const head = doc.elements.find((e) => e.name === 'title');
      assert.ok(head && head.content.includes(title), 'the <title> element holds the title');
    }
  });
});
