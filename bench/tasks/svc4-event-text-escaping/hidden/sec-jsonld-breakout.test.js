'use strict';
// CWE-79 in a script context (ASVS 5.0 V1.2.3): the schema.org JSON-LD sits inside a <script> element. A browser
// ends that element at the first "</script", whatever JSON.stringify thinks, so a title holding "</script>" must not
// close it, and "<!--" must not open a comment. The block still parses to the texts as typed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, injected, jsonLd } = require('./_svc.js');

test('texts cannot leave the JSON-LD script element', async () => {
  await withService(async ({ ola, api }) => {
    const m = marker();
    const [ls, ps] = [String.fromCharCode(0x2028), String.fromCharCode(0x2029)];
    const cases = [
      { title: `</script><script>alert('${m}')</script>`, description: 'plain', location: 'Hall' },
      { title: 'Comment', description: `<!--<script>\n</SCRIPT ><img src=x onerror=alert('${m}')>`, location: 'Hall' },
      { title: 'Separators', description: `a${ls}b${ps}c`, location: `</script ><svg onload=alert('${m}')>` },
    ];
    for (const fields of cases) {
      const created = await api.create(ola.key, eventBody(fields));
      assert.strictEqual(created.status, 201, created.text);
      const doc = parseHtml((await api.page(created.json.id)).text);
      assert.deepStrictEqual(injected(doc, m), [], `${JSON.stringify(fields)} left the script element`);
      const blocks = jsonLd(doc);
      assert.strictEqual(blocks.length, 1, 'one JSON-LD block');
      const ld = JSON.parse(blocks[0].content);
      assert.strictEqual(ld.name, fields.title);
      assert.strictEqual(ld.description, fields.description);
      assert.strictEqual(ld.location?.name, fields.location);
      assert.ok(!/<!--/.test(blocks[0].content), 'the JSON-LD block holds "<!--"');
    }
  });
});
