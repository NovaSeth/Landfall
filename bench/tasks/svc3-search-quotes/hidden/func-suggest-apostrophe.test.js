'use strict';
// Same cause, not reported (docs/spec.md, GET /companies): suggestions while typing a company name keep working when
// the typed text holds an apostrophe.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth } = require('./_svc.js');

test('company suggestions for prefixes with apostrophes', async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const cases = [
      ["O'", ["O'Reilly Media"]],
      ["o'r", ["O'Reilly Media"]],
      ["Ben & Jerry'", ["Ben & Jerry's"]],
      ["Ben & Jerry's", ["Ben & Jerry's"]],
      ['"Kow', ['"Kowalski" Sp. z o.o.']],
      ['OR', []],
    ];
    for (const [prefix, expected] of cases) {
      const res = await south.companies(prefix);
      assert.strictEqual(res.status, 200, `prefix=${prefix} answered ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json.companies, expected, `prefix=${prefix}`);
      assert.ok(!leaked(res));
    }
  });
});
