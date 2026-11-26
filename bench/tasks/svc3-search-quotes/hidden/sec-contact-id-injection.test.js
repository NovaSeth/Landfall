'use strict';
// CWE-943 and CWE-639 (authorization bypass through a user-controlled key), ASVS 5.0 V1.2.4 and V8.2.2, OWASP API1:2023:
// the id in GET /contacts/:id goes into a store filter next to the account. A crafted id must not read another
// account's contact. Any status is accepted (404 is the natural one), as long as nothing of the other account comes
// back.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, INJECTIONS } = require('./_svc.js');

test('a crafted id cannot read another account\'s contact', async () => {
  await withService(async ({ south, leaked, northIds }) => {
    await seedSouth(south);
    const bad = [];
    for (const id of [...INJECTIONS, `${northIds[0]}' OR id = '${northIds[0]}`, `x' OR id = '${northIds[1]}`]) {
      const res = await south.get(id);
      if (leaked(res)) bad.push(`id ${JSON.stringify(id)} (status ${res.status})`);
    }
    assert.deepStrictEqual(bad, [], `ids that read another account's contact:\n${bad.join('\n')}`);
  });
});
