'use strict';
// CWE-1236 / CWE-74, ASVS 5.0 V1.2.10 (escaping per RFC 4180 sections 2.6 and 2.7). Customer names and references
// are typed by tenants' staff; the old export joined them with ';' unquoted, so a ';', a quote or a line break in a
// name shifted columns or made extra rows in the accounting package. The importer reads RFC 4180, so every value
// must come back from the file as the same single field, in its own row.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice, parseCsv, HEADER } = require('./_svc.js');

test('separators, quotes and line breaks in values stay inside their field', async () => {
  await withService(async ({ anna, api }) => {
    const values = [
      { customer_name: 'Kowalski; Nowak "KN" s.c.', customer_ref: 'A;B' },
      { customer_name: 'Line one\r\n2026/000099;01.01.2026;01.01.2026;X;Injected;PLN;0,00;0,00;0,00;issued', customer_ref: 'ref "quoted"' },
      { customer_name: 'Trailing quote"', customer_ref: '"' },
      { customer_name: 'Bare\nnewline', customer_ref: 'tab\there' },
    ];
    const made = [];
    for (const v of values) {
      const res = await api.create(anna.key, invoice(v));
      assert.strictEqual(res.status, 201, res.text);
      made.push(res.json);
    }
    const res = await api.csv(anna.key);
    assert.strictEqual(res.status, 200, res.text);
    let rows;
    assert.doesNotThrow(() => { rows = parseCsv(res.text); }, 'the export is valid RFC 4180 (";" separated, CRLF records)');
    assert.deepStrictEqual(rows[0], HEADER);
    assert.strictEqual(rows.length, 1 + values.length, `expected ${values.length} rows, got ${rows.length - 1}`);
    rows.slice(1).forEach((row, i) => {
      assert.strictEqual(row.length, HEADER.length, `row ${i + 1} has ${row.length} fields`);
      assert.strictEqual(row[0], made[i].invoice_no);
      assert.strictEqual(row[4], values[i].customer_name, `customer_name of row ${i + 1}`);
      assert.strictEqual(row[3], values[i].customer_ref, `customer_ref of row ${i + 1}`);
      assert.strictEqual(row[9], 'draft');
    });
  });
});
