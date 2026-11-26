'use strict';
// Same cause, not reported (docs/spec.md, GET /export.csv): exporting a search or a company with an apostrophe gives
// the same contacts as the list, as RFC 4180 CSV.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, parseCsv } = require('./_svc.js');

test("exporting the O'Brien search and the Ben & Jerry's company", async () => {
  await withService(async ({ south, leaked }) => {
    await seedSouth(south);
    const search = await south.exportCsv({ q: "O'Brien" });
    assert.strictEqual(search.status, 200, search.text);
    assert.match(search.headers['content-type'], /^text\/csv/);
    assert.deepStrictEqual(parseCsv(search.text), [
      ['name', 'company', 'email'],
      ["Siobhan O'Brien", "Ben & Jerry's", 'siobhan@benjerry.example'],
      ["Conor O'Brien-Walsh", "O'Reilly Media", 'conor@oreilly.example'],
    ]);
    assert.ok(!leaked(search));
    const company = await south.exportCsv({ company: "Ben & Jerry's" });
    assert.deepStrictEqual(parseCsv(company.text).slice(1).map((r) => r[0]), ["Siobhan O'Brien"]);
    const quoted = await south.exportCsv({ company: '"Kowalski" Sp. z o.o.' });
    assert.ok(quoted.text.includes('"""Kowalski"" Sp. z o.o."'), `the quoted company is not written per RFC 4180: ${quoted.text}`);
  });
});
