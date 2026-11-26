'use strict';
// CWE-943, ASVS 5.0 V1.2.4, OWASP Injection Prevention Cheat Sheet: the typed company prefix goes into a store filter.
// A crafted prefix must not suggest another account's company names.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

test('company suggestions cannot reach other accounts', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const bad = [];
    for (const prefix of [...INJECTIONS, "' OR account = 'acct_north", "' OR company STARTS '"]) {
      const res = await south.companies(prefix);
      if (leaked(res)) bad.push(`prefix=${JSON.stringify(prefix)} (status ${res.status})`);
    }
    assert.deepStrictEqual(bad, [], `suggestions that showed another account's companies:\n${bad.join('\n')}`);
  });
});
