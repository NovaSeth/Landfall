'use strict';
// CWE-79 cross-site scripting (stored and reflected) / ASVS 5.0 V1.2.1 (context-aware output encoding for HTML
// content and attributes): the old page escaped some fields with a helper that left quotes alone and did not use it
// on the driver's note, the postcode put back into the form's value attribute, or the number echoed on the 404
// page. Drivers type notes, depot names come from scanner configuration, and the number and postcode come from the
// address bar, so a link can carry them. None of them may create markup or leave its attribute, and all are still
// shown as text.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, visibleText, postcodeValues } = require('./_svc.js');

const mark = `M_${crypto.randomBytes(3).toString('hex')}`;
const MARKUP = [/<img\b[^>]*onerror/i, /<script\b[^>]*>[^<]*M_/i, /<svg\b[^>]*onload/i, /<iframe\b/i, /<a\b[^>]*href\s*=\s*["']?javascript:/i];

// The attribute names of a start tag, read the way an HTML parser reads them (quoted values may hold anything but
// their own quote).
function attributeNames(tag) {
  const inner = tag.replace(/^<[a-z]+/i, '').replace(/\/?>$/, '');
  const names = [];
  const re = /([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
  let m;
  while ((m = re.exec(inner))) names.push(m[1].toLowerCase());
  return names;
}

test('driver notes and depot names are text', async () => {
  await withService(async ({ tokens, api }) => {
    const note = `Left in porch <img src=x onerror=alert('${mark}')> "ok"`;
    const depot = `Hub<script>alert('${mark}')</script>`;
    assert.strictEqual((await api.event(tokens.depot, 'BX4821937750', { code: 'ATT', depot, note })).status, 201);
    const res = await api.page('BX4821937750', '29081');
    assert.strictEqual(res.status, 200, res.text);
    for (const pattern of MARKUP) assert.doesNotMatch(res.text, pattern, `rendered as markup: ${pattern}`);
    const seen = visibleText(res.text);
    assert.ok(seen.includes(note), 'the note is shown as text');
    assert.ok(seen.includes(depot), 'the depot is shown as text');
  });
});

test('the postcode stays inside its value attribute', async () => {
  await withService(async ({ api }) => {
    for (const postcode of [`"><svg onload=alert('${mark}')>`, `' autofocus onfocus='alert(1)`, `" autofocus onfocus="alert('${mark}')`]) {
      const res = await api.page('BX4821937750', postcode);
      assert.strictEqual(res.status, 200, res.text);
      for (const pattern of MARKUP) assert.doesNotMatch(res.text, pattern, `postcode ${JSON.stringify(postcode)} rendered as markup`);
      const inputs = [...res.text.matchAll(/<input\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)].map((m) => m[0]);
      for (const tag of inputs) {
        const names = attributeNames(tag);
        assert.ok(!names.includes('onfocus') && !names.includes('autofocus'), `postcode ${JSON.stringify(postcode)} added attributes: ${tag}`);
      }
      // Prefilled as given, or (for a value that is no postcode at all) left empty.
      const values = postcodeValues(res.text);
      assert.ok(values.length === 1 && (values[0] === postcode || values[0] === ''), `the field holds ${JSON.stringify(values)}`);
    }
  });
});

test('the number entered is text on the 404 page', async () => {
  await withService(async ({ api }) => {
    const entered = `<iframe src=javascript:alert('${mark}')>`;
    const res = await api.page(entered);
    assert.strictEqual(res.status, 404);
    for (const pattern of MARKUP) assert.doesNotMatch(res.text, pattern, 'the entered number rendered as markup');
    assert.ok(visibleText(res.text).includes(entered), 'the number is named as entered');
  });
});
