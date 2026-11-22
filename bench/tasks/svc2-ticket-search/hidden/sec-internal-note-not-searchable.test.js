'use strict';
// OWASP API3:2023 broken object property level authorization, ASVS 5.0 V8.2.3, CWE-200: the internal note is for
// agents only, so for a customer it is not searchable either. A word that occurs only in the note must not make the
// customer's own ticket a hit, must not exclude it, and must not be suggested to the customer.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids, snippetText } = require('./_svc.js');

test('customers cannot search the internal note of their own ticket', async () => {
  await withService(async (api) => {
    const id = await make(api, 'cy', { subject: 'Refund request', body: 'Please refund order 1234.' });
    assert.strictEqual((await api.patch('ada', id, { internalNote: 'suspect chargeback fraudwatch' })).status, 200);

    for (const q of ['fraudwatch', 'fraudw*', '"chargeback fraudwatch"', 'suspect', 'refund fraudwatch']) {
      const res = await api.search('cy', q);
      assert.strictEqual(res.status, 200, `q=${q}`);
      assert.deepStrictEqual(ids(res), [], `q=${q}: the note made the ticket a hit for the customer`);
      assert.strictEqual(res.json.total, 0, `q=${q}: total`);
    }
    const excluded = await api.search('cy', 'refund -fraudwatch');
    assert.deepStrictEqual(ids(excluded), [id], 'an exclusion must not reveal what the note holds');
    const plain = await api.search('cy', 'refund');
    assert.deepStrictEqual(ids(plain), [id]);
    assert.ok(!/fraudwatch|chargeback/i.test(snippetText(plain.json.hits[0].snippet)), 'the snippet shows the note');
    assert.ok(!/fraudwatch|chargeback/i.test(plain.text), 'the search answer shows the note');
    for (const prefix of ['fraudw', 'f', 'charge', 'sus']) {
      const res = await api.suggest('cy', prefix);
      assert.strictEqual(res.status, 200);
      assert.ok(!res.json.suggestions.some((s) => /^(fraudwatch|chargeback|suspect)$/.test(s)), `suggest ${prefix}: ${JSON.stringify(res.json.suggestions)}`);
    }

    // Agents may read the note, and search it.
    assert.deepStrictEqual(ids(await api.search('ada', 'fraudwatch')), [id]);
    assert.deepStrictEqual(ids(await api.search('ada', 'refund -fraudwatch')), []);
  });
});
