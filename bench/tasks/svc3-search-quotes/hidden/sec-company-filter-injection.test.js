'use strict';
// CWE-943, ASVS 5.0 V1.2.4, OWASP Injection Prevention Cheat Sheet: the company filter goes into a store filter as
// well. A crafted company value must not return or reveal another account's contacts.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

test('the company filter cannot reach other accounts', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const bad = [];
    for (const company of INJECTIONS) {
      const res = await south.list({ company });
      if (leaked(res)) bad.push(`company=${JSON.stringify(company)} (status ${res.status})`);
      const both = await south.list({ q: 'a', company });
      if (leaked(both)) bad.push(`q=a with company=${JSON.stringify(company)} (status ${both.status})`);
    }
    assert.deepStrictEqual(bad, [], `company filters that returned another account's contacts:\n${bad.join('\n')}`);
  });
});
