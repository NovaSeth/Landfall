'use strict';
// CWE-79 stored XSS: the description (written with its line breaks kept) and the location (written as the map link
// text) are encoded for HTML on the public page; markup in them is shown as text.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, injected } = require('./_svc.js');

test('markup in the description and the location is shown as text', async () => {
  await withService(async ({ ola, api }) => {
    const m = marker();
    const cases = [
      { description: `Line one\n<img src=x onerror=alert('${m}')>\nLine three`, location: 'Hall' },
      { description: `<script>alert('${m}')</script>`, location: `<svg onload=alert('${m}')>Hall` },
      { description: 'Plain', location: `Pub <script>alert('${m}')</script>` },
      { description: `a\n<details open ontoggle=alert('${m}')>`, location: '<b>Bold</b> place' },
    ];
    for (const fields of cases) {
      const created = await api.create(ola.key, eventBody(fields));
      assert.strictEqual(created.status, 201, created.text);
      const doc = parseHtml((await api.page(created.json.id)).text);
      assert.deepStrictEqual(injected(doc, m), [], `${JSON.stringify(fields)} became markup`);
      for (const line of fields.description.split('\n')) assert.ok(doc.text.includes(line), `description line ${JSON.stringify(line)} is not shown`);
      assert.ok(doc.text.includes(fields.location), `location ${JSON.stringify(fields.location)} is not shown`);
      assert.ok(!doc.elements.some((e) => e.name === 'details'), 'a <details> element came from the description');
    }
  });
});
