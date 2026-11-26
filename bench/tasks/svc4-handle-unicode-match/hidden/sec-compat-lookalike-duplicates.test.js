'use strict';
// CWE-1007 homoglyphs / CWE-178 Improper Handling of Case Sensitivity / RFC 8265 (UsernameCaseMapped: width mapping,
// case mapping, NFC; compatibility characters disallowed): a new account must not look like an existing member.
// Ligatures (U+FB01 "fi") and fullwidth letters fold to the same text as an existing handle under compatibility
// normalization; the Kelvin sign (U+212A) is canonically equivalent to "K", so NFC alone folds it. Each spelling is
// refused, either as taken or as not allowed. The existing members are untouched.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const fullwidth = (text) => [...text].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join('');

test('compatibility spellings of existing handles are not new accounts', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('fiona', 'sopranos-rule')).status, 201);
    const spellings = ['\ufb01ona', fullwidth('fiona'), `${fullwidth('F')}iona`, 'fio\uff4ea', '\u212aim', fullwidth('kim'), 'k\uff49m'];
    for (const handle of spellings) {
      const res = await api.register(handle, 'impostor-pass-1');
      assert.ok(!is2xx(res), `${JSON.stringify(handle)} (${[...handle].map((c) => c.codePointAt(0).toString(16)).join(' ')}) was registered next to an existing member`);
    }
    assert.strictEqual((await api.signIn('fiona', 'sopranos-rule')).status, 200);
    assert.strictEqual((await api.signIn('kim', 'alto-and-proud')).status, 200);
    assert.strictEqual((await api.profile('fiona')).json.handle, 'fiona');
  }, { legacy: [{ handle: 'Kim', password: 'alto-and-proud' }] });
});
