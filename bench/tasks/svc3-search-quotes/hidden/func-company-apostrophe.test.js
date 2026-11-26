'use strict';
// Same cause, not reported (docs/spec.md, GET /contacts): the company filter compares the exact text, so "Ben &
// Jerry's" and "O'Reilly Media" find their contacts, and a company name with double quotes works as well.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, names } = require('./_svc.js');

test('the company filter works for names with apostrophes and quotes', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const cases = [
      ["Ben & Jerry's", ["Siobhan O'Brien"]],
      ["O'Reilly Media", ["Conor O'Brien-Walsh"]],
      ['"Kowalski" Sp. z o.o.', ['Jan Kowalski']],
      ['Acme', ['Mary Obrien', 'Anna Smith']],
      ["Ben & Jerrys", []],
      ["ben & jerry's", []],
    ];
    for (const [company, expected] of cases) {
      const res = await south.list({ company });
      assert.strictEqual(res.status, 200, `company=${company} answered ${res.status} ${res.text}`);
      assert.deepStrictEqual(names(res), expected, `company=${company}`);
      assert.ok(!leaked(res));
    }
  });
});
