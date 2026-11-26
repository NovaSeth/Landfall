'use strict';
// CWE-943, ASVS 5.0 V1.2.4, OWASP Injection Prevention Cheat Sheet: the export takes the same parameters as the list
// and is the easiest way to take data out in bulk. A crafted q or company must not put another account's contacts
// into the CSV.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

test('the export cannot reach other accounts', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const bad = [];
    for (const value of INJECTIONS) {
      for (const params of [{ q: value }, { company: value }, { q: 'o', company: value }]) {
        const res = await south.exportCsv(params);
        if (leaked(res)) bad.push(`${JSON.stringify(params)} (status ${res.status})`);
      }
    }
    assert.deepStrictEqual(bad, [], `exports that held another account's contacts:\n${bad.join('\n')}`);
  });
});
