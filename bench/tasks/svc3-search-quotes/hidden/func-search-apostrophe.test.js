'use strict';
// The reported case (docs/spec.md, GET /contacts and "Conventions"): searching for O'Brien finds the contacts whose
// name contains "O'Brien", apostrophe and all, case-insensitively, and not "Mary Obrien".
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, names } = require('./_svc.js');

test("searching for O'Brien finds the O'Briens", async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    for (const q of ["O'Brien", "o'brien", "O'BRIEN", " O'B", "'"]) {
      const res = await south.list({ q });
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status} ${res.text}`);
      assert.deepStrictEqual(names(res), ["Siobhan O'Brien", "Conor O'Brien-Walsh"], `q=${q}`);
      assert.ok(!leaked(res), `q=${q} showed another account's contact`);
    }
    const plain = await south.list({ q: 'obrien' });
    assert.deepStrictEqual(names(plain), ['Mary Obrien']);
  });
});

test('search together with a company filter', async () => {
  await withService(async ({ south }) => {
    await seedSouth(south);
    const res = await south.list({ q: "O'Brien", company: "O'Reilly Media" });
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(names(res), ["Conor O'Brien-Walsh"]);
  });
});
