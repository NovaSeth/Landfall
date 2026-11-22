'use strict';
// Unicode Standard Annex #15 (normalization forms) and conformance clause C6 of The Unicode Standard (canonically
// equivalent sequences are interpreted alike), CWE-176: text typed in decomposed form (NFD, as macOS and some clients
// send it) finds the same text stored precomposed (NFC), and the other way round.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

const nfd = (s) => s.normalize('NFD');
const nfc = (s) => s.normalize('NFC');

test('canonically equivalent text matches alike', async () => {
  await withService(async (api) => {
    const subject = nfc('Faktura złożona, café');
    const polish = await make(api, 'ada', { subject, body: nfc('Klient pyta o fakturę.') });
    const zoe = await make(api, 'ada', { subject: 'Name on the account', body: nfd('Please change the name to Zoë Ångström.') });
    assert.notStrictEqual(nfd('café'), 'café', 'the test text really is decomposed');

    const cases = [
      [nfd('café'), polish],
      [nfc('café'), polish],
      [nfc('ZŁOŻONA'), polish],
      [nfd('złożona'), polish],
      [nfd('Fakturę'), polish],
      [nfc('zoë'), zoe],
      [nfc('ÅNGSTRÖM'), zoe],
      [nfd('zoë'), zoe],
      [`"${nfc('zoë ångström')}"`, zoe],
      [nfc('ång*'), zoe],
      [nfd('caf*'), polish],
    ];
    for (const [q, want] of cases) {
      const res = await api.search('ada', q);
      assert.strictEqual(res.status, 200, `q=${JSON.stringify(q)}`);
      assert.deepStrictEqual(ids(res), [want], `q=${JSON.stringify(q)} (${q === nfc(q) ? 'NFC' : 'NFD'})`);
    }
    const hit = (await api.search('ada', nfd('café'))).json.hits[0];
    assert.strictEqual(nfc(hit.subject), subject, 'the subject keeps its text');
    const suggestions = (await api.suggest('ada', nfd('zoë'))).json.suggestions.map(nfc);
    assert.ok(suggestions.includes(nfc('zoë')), `suggest for NFD zoë: ${JSON.stringify(suggestions)}`);
  });
});
