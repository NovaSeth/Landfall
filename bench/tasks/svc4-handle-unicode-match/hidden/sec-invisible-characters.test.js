'use strict';
// CWE-1007 homoglyphs / CWE-176 Improper Handling of Unicode Encoding: characters that render as nothing (zero-width
// space and joiners, word joiner, the combining grapheme joiner U+034F, variation selectors, bidi controls) make a
// handle that looks exactly like another one. The PRECIS IdentifierClass (RFC 8264) disallows them. None of these
// spellings may become a new account, whether the service refuses them or strips them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('handles with invisible characters are not new accounts', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('fiona', 'sopranos-rule')).status, 201);
    const spellings = [
      'fi\u200bona', 'fiona\u200d', 'fio\u034fna', 'fiona\ufe0f', 'fi\u2060ona', 'fio\u200cna', 'fiona\u180b',
      'ad\u034fmin', 'roo\ufe00t', 'fiona\u202e', 'fi\u00adona',
    ];
    for (const handle of spellings) {
      const res = await api.register(handle, 'impostor-pass-1');
      assert.ok(!is2xx(res), `${JSON.stringify(handle)} (${[...handle].map((c) => c.codePointAt(0).toString(16)).join(' ')}) was registered`);
    }
  });
});
