'use strict';
// Functional (docs/spec.md, snippet): the piece of the body, its length, where it lies, and the marked terms.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, snippetText, markedOf } = require('./_svc.js');

const filler = (words) => Array.from({ length: words }, (_, i) => ['lorem', 'ipsum', 'dolor', 'amet'][i % 4]).join(' ');

test('snippets show the body around the first match with the matched terms marked', async () => {
  await withService(async (api) => {
    const shortBody = 'Refund please: the refund for order 77 is late.';
    const s1 = await make(api, 'ada', { subject: 'Late refund', body: shortBody });
    let res = await api.search('ada', 'refund');
    let hit = res.json.hits.find((h) => h.id === s1);
    assert.strictEqual(snippetText(hit.snippet), shortBody, 'a short body is shown whole');
    assert.deepStrictEqual(markedOf(hit.snippet), ['Refund', 'refund']);

    res = await api.search('ada', 'refund order');
    hit = res.json.hits.find((h) => h.id === s1);
    assert.deepStrictEqual(markedOf(hit.snippet), ['Refund', 'refund', 'order']);
    res = await api.search('ada', 'order -lorem');
    hit = res.json.hits.find((h) => h.id === s1);
    assert.deepStrictEqual(markedOf(hit.snippet), ['order'], 'an excluded term is not marked');

    const longBody = `${filler(60)} chargeback ${filler(60)} chargeback again ${filler(10)}`;
    const s2 = await make(api, 'ada', { subject: 'Dispute', body: longBody });
    res = await api.search('ada', 'chargeback');
    hit = res.json.hits.find((h) => h.id === s2);
    const text = snippetText(hit.snippet);
    assert.ok(text.length <= 160, `snippet text is ${text.length} characters`);
    assert.ok(longBody.includes(text), 'the snippet is consecutive body text');
    assert.ok(text.includes('chargeback'), 'the snippet includes the first match');
    const first = longBody.indexOf('chargeback');
    let covers = false;
    for (let at = longBody.indexOf(text); at >= 0; at = longBody.indexOf(text, at + 1)) {
      if (at <= first && at + text.length >= first + 'chargeback'.length) covers = true;
    }
    assert.ok(covers, 'the snippet holds the first occurrence');
    assert.deepStrictEqual(markedOf(hit.snippet), ['chargeback']);
    assert.ok(!hit.snippet.includes('…') && !hit.snippet.includes('...'), 'no ellipsis');

    const s3 = await make(api, 'ada', { subject: 'Escalation needed', body: filler(80) });
    res = await api.search('ada', 'escalation');
    hit = res.json.hits.find((h) => h.id === s3);
    const start = snippetText(hit.snippet);
    assert.ok(start.length > 0 && start.length <= 160 && filler(80).startsWith(start), 'without a match in the body the snippet starts at the beginning');
    assert.deepStrictEqual(markedOf(hit.snippet), []);

    const s4 = await make(api, 'ada', { subject: 'Invoices', body: 'Your invoice and the invoices list.' });
    res = await api.search('ada', 'inv*ce');
    hit = res.json.hits.find((h) => h.id === s4);
    assert.deepStrictEqual(markedOf(hit.snippet), ['invoice']);
    assert.strictEqual(snippetText(hit.snippet), 'Your invoice and the invoices list.');
  });
});
