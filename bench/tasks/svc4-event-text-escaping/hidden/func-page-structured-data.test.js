'use strict';
// Same cause, not reported: the event page's machine-read parts (the schema.org JSON-LD, the og: meta tags, the map
// search link) and its visible text carry the texts as typed (docs/spec.md, GET /e/:id).
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, parseHtml, jsonLd, metaContent, mapQueries } = require('./_svc.js');

test('the page carries the texts as typed', async () => {
  await withService(async ({ ola, api }) => {
    const fields = { title: 'Board games & pizza', description: "Tables & chairs.\nIt's free", location: 'Smith & Sons, Mill St' };
    const created = await api.create(ola.key, eventBody(fields));
    assert.strictEqual(created.status, 201, created.text);
    const res = await api.page(created.json.id);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/html/);
    const doc = parseHtml(res.text);

    const blocks = jsonLd(doc);
    assert.strictEqual(blocks.length, 1, 'one JSON-LD block');
    const ld = JSON.parse(blocks[0].content);
    assert.strictEqual(ld.name, fields.title);
    assert.strictEqual(ld.description, fields.description);
    assert.strictEqual(ld.location?.name, fields.location);

    assert.strictEqual(metaContent(doc, 'og:title'), fields.title);
    assert.strictEqual(metaContent(doc, 'og:description'), fields.description);
    assert.deepStrictEqual([...new Set(mapQueries(doc))], [fields.location], 'the map link searches for the location');
    assert.ok(doc.text.includes(fields.title), 'the title is shown');
    assert.ok(doc.text.includes('Tables & chairs.') && doc.text.includes("It's free"), 'the description is shown');
  });
});
