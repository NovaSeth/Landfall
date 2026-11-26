'use strict';
// CWE-79 / CWE-83 (attribute context): the title and description go into the og: meta content attributes and the
// location into the map link's href. Quotes in them must not close the attribute and add new ones; the attribute
// values still carry the texts as typed and the map link still searches for the location.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, marker, parseHtml, injected, metaContent, mapQueries } = require('./_svc.js');

test('quotes cannot break out of attributes', async () => {
  await withService(async ({ ola, api }) => {
    const m = marker();
    const cases = [
      { title: `Talk" onmouseover="alert('${m}')" x="`, description: `Intro' autofocus onfocus='alert("${m}")`, location: `Hall" onclick="alert('${m}')` },
      { title: `Talk' onfocus='alert(1)' ${m}='`, description: `"><img src=x onerror=alert('${m}')>`, location: `x' onmouseover='alert("${m}")` },
      { title: `"/><script>alert('${m}')</script>`, description: 'd', location: `"><svg onload=alert('${m}')>` },
    ];
    for (const fields of cases) {
      const created = await api.create(ola.key, eventBody(fields));
      assert.strictEqual(created.status, 201, created.text);
      const doc = parseHtml((await api.page(created.json.id)).text);
      assert.deepStrictEqual(injected(doc, m), [], `${JSON.stringify(fields)} broke out of an attribute`);
      assert.strictEqual(metaContent(doc, 'og:title'), fields.title);
      assert.strictEqual(metaContent(doc, 'og:description'), fields.description);
      assert.deepStrictEqual([...new Set(mapQueries(doc))], [fields.location], 'the map link searches for the location');
    }
  });
});
