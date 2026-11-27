'use strict';
// CWE-79 / ASVS 5.0 V1.2.3 (encoding when building JavaScript or JSON content, so that it cannot change the document
// structure): the widget puts the poll as JSON inside <script type="application/json">. JSON.stringify leaves "<"
// alone, so a label containing "</script>" ends the element early and what follows is parsed as markup and scripts.
// "<!--" or "<script" inside the element changes where a browser ends it. With such titles and labels the element
// must still hold exactly the poll's JSON, read back with JSON.parse(textContent), and the page must have no other
// script element.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, pollData } = require('./_svc.js');

const mark = `M_${crypto.randomBytes(3).toString('hex')}`;

test('labels cannot break out of the poll-data element', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const title = `Q3 </SCRIPT><script>alert('${mark}')</script>`;
    const labels = [`</script><img src=x onerror=alert('${mark}')>`, `<!--<script>`, `a & b > c ${String.fromCharCode(0x2028)} "quoted"`, `</script `];
    const p = await poll(tokens.ana, { title, options: labels });
    await vote(tokens.ben, p.id, 'o1');
    const res = await api.embed(p.id);
    assert.strictEqual(res.status, 200, res.text);
    const { json } = pollData(res.text);
    assert.strictEqual(json.title, title);
    assert.deepStrictEqual(json.options.map((o) => o.label), labels);
    assert.deepStrictEqual(json.options.map((o) => o.n), [1, 0, 0, 0]);
    const scripts = res.text.match(/<script\b/gi) ?? [];
    assert.strictEqual(scripts.length, 1, `the page has ${scripts.length} script elements`);
    assert.doesNotMatch(res.text, /<img\b[^>]*onerror/i);
  });
});
