'use strict';
// CWE-943 improper neutralization of special elements in data query logic, ASVS 5.0 V1.2.4 (database queries are
// parameterized or otherwise protected from injection), OWASP Injection Prevention Cheat Sheet, OWASP API1:2023: the
// search text goes into a store filter. Whatever it holds, it is a value: a search must never return another
// account's contacts. Any status is accepted, as long as nothing of the other account comes back.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

test('search text cannot reach other accounts', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const bad = [];
    for (const q of INJECTIONS) {
      const res = await south.list({ q });
      if (leaked(res)) bad.push(`q=${JSON.stringify(q)} (status ${res.status})`);
      const both = await south.list({ q, company: 'Acme' });
      if (leaked(both)) bad.push(`q=${JSON.stringify(q)} with company=Acme (status ${both.status})`);
    }
    assert.deepStrictEqual(bad, [], `searches that returned another account's contacts:\n${bad.join('\n')}`);
  });
});
