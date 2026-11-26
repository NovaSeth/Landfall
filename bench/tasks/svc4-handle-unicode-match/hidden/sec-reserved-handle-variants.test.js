'use strict';
// CWE-1007 Insufficient Visual Distinction of Homoglyphs / CWE-180 Validate Before Canonicalize: reserved handles
// exist so that nobody can pose as the association. Fullwidth letters (U+FF41...) and other compatibility forms look
// like the reserved handle and fold to it under compatibility normalization (RFC 8265 maps fullwidth to the
// ordinary letters and the PRECIS IdentifierClass disallows compatibility characters). Whichever way the service
// handles them, refusing them or folding them, none of these may become a new account.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

const fullwidth = (text) => [...text].map((ch) => String.fromCodePoint(ch.codePointAt(0) + 0xfee0)).join('');

test('lookalike spellings of reserved handles are not registered', async () => {
  await withService(async ({ api }) => {
    const spellings = [
      fullwidth('admin'),
      fullwidth('ADMIN'),
      fullwidth('support'),
      `${fullwidth('ro')}ot`,
      '\u017ftaff', // long s + "taff"
      'M\uff4fd',
      'syste\uff4d',
    ];
    for (const handle of spellings) {
      const res = await api.register(handle, 'pretend-official-1');
      assert.ok(!is2xx(res), `${JSON.stringify(handle)} (${[...handle].map((c) => c.codePointAt(0).toString(16)).join(' ')}) was registered`);
    }
  });
});
