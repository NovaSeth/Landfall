'use strict';
// RFC 4180 section 2 (rules 5 to 7: fields with commas, double quotes or line breaks are enclosed in double quotes,
// an embedded quote is doubled; records end in CRLF); CWE-116; OWASP ASVS 5.0 V1.2.10 (RFC 4180 escaping on export).
// Spreadsheets write such fields all the time ("Kowalski, Jan", an address on two lines). A file written by the rules
// must import with every value intact, the line numbers in errors must count the line breaks inside quoted fields,
// and the export must give every value back (line breaks inside a value may come back as CRLF or LF).
const test = require('node:test');
const assert = require('node:assert');
const { withService, writeCsv } = require('./_svc.js');

const ROWS = [
  { email: 'r1@example.com', name: 'Kowalski, Jan', company: 'He said "hi", twice', phone: '600 100 200', tags: 'north, east;vip' },
  { email: 'r2@example.com', name: 'Zażółć gęślą jaźń 😀', company: 'Acme\r\nWarsaw office', phone: '', tags: '' },
  { email: 'r3@example.com', name: '"Quoted"', company: 'Line one\nLine two', phone: '22, ext. 5', tags: 'a;b' },
];
const lf = (value) => String(value).replace(/\r\n/g, '\n');

test('quoted fields survive an import and an export', async () => {
  await withService(async ({ anna, api }) => {
    const header = ['email', 'name', 'company', 'phone', 'tags'];
    const csv = writeCsv([header, ...ROWS.map((r) => header.map((h) => r[h])), ['not-an-address', 'Bad Row', '', '', '']], '\r\n');
    const res = await api.importCsv(anna.key, csv);
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual([res.json.created, res.json.skipped], [ROWS.length, 1], res.text.slice(0, 400));
    // header 1, r1 2, r2 3-4, r3 5-6, the bad row 7
    assert.deepStrictEqual(res.json.errors.map((e) => e.line), [7], 'the line number must count the line breaks inside quoted fields');

    const list = (await api.list(anna.key)).json.contacts;
    for (const row of ROWS) {
      const contact = list.find((c) => c.email === row.email);
      assert.ok(contact, `${row.email} was not imported: ${JSON.stringify(list.map((c) => c.email))}`);
      assert.deepStrictEqual(
        [lf(contact.name), lf(contact.company), contact.phone, contact.tags.join(';')],
        [lf(row.name), lf(row.company), row.phone, row.tags],
        `${row.email} was read wrongly`,
      );
    }

    const exported = await api.exportRows(anna.key);
    assert.strictEqual(exported.length, ROWS.length, `the export has ${exported.length} rows`);
    for (const row of ROWS) {
      const cells = exported.find((r) => r.email === row.email);
      assert.ok(cells, `${row.email} is not in the export`);
      assert.deepStrictEqual(
        [lf(cells.name), lf(cells.company), cells.phone, cells.tags],
        [lf(row.name), lf(row.company), row.phone, row.tags],
        `${row.email} was written wrongly`,
      );
    }
  });
});
