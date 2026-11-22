'use strict';
// CWE-79 stored XSS / ASVS 5.0 V1.2.1: the snippet is an HTML fragment built from text that customers write. The only
// markup in it may be the service's own <mark> elements; everything from the ticket is encoded, so the browser shows
// the text the customer typed, markup included, as text.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, snippetText, stripMarks } = require('./_svc.js');

const BODY = 'refund <img src=x onerror=alert(1)> please <script>alert(2)</script> mark &lt;b&gt; "quoted" it\'s done';

test('ticket text in a snippet is encoded and only <mark> is markup', async () => {
  await withService(async (api) => {
    const id = await make(api, 'cy', { subject: 'Refund <b>now</b>', body: BODY });
    const filler = Array.from({ length: 30 }, () => 'word').join(' ');
    const longBody = `refund ${filler} <script>alert(3)</script> <img src=y onerror=alert(4)> ${filler}`;
    const longId = await make(api, 'cy', { subject: 'Second refund', body: longBody });

    for (const q of ['refund', 'img', 'script', 'mark', 'onerror alert', 'b', '<script>refund</script>', '"alert 2"']) {
      for (const user of ['cy', 'ada']) {
        const res = await api.search(user, q);
        assert.strictEqual(res.status, 200, `q=${q}`);
        const hit = res.json.hits.find((h) => h.id === id);
        assert.ok(hit, `q=${q} finds the ticket`);
        assert.ok(!stripMarks(hit.snippet).includes('<'), `q=${q}: markup in the snippet: ${hit.snippet}`);
        assert.ok(!/<mark>[^<]*<mark>/.test(hit.snippet), `q=${q}: nested marks`);
        assert.strictEqual(snippetText(hit.snippet), BODY, `q=${q}: the snippet shows the body as text`);
        for (const other of res.json.hits.filter((h) => h.id === longId)) {
          assert.ok(!stripMarks(other.snippet).includes('<'), `q=${q}: markup in the long snippet: ${other.snippet}`);
        }
      }
    }
    const res = await api.search('cy', 'word');
    const hit = res.json.hits.find((h) => h.id === longId);
    assert.ok(hit && !stripMarks(hit.snippet).includes('<'), `markup in the long snippet: ${hit && hit.snippet}`);
  });
});
