'use strict';
// RFC 4180 / CWE-116 improper encoding of output: a customer name containing a comma, a double quote or a line break
// must stay one field of one record in the export. Joining fields with commas shifts the amounts into the wrong
// columns, so the accountant's spreadsheet books wrong totals.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line } = require('./_app.js');

test('names with commas, quotes and line breaks stay in one field', async () => {
  await withPortal(async ({ A }) => {
    const names = ['Kowalski, Nowak i Wspólnicy sp.j.', 'Firma "Krzak" sp. z o.o.', 'Dom "Pod Lipami", Kraków', 'Hurtownia Zakupy\nDział Zbytu'];
    const issued = [];
    for (const [i, name] of names.entries()) {
      const res = await A.post('/customers', { name });
      if (i === 3 && res.status >= 400 && res.status < 500) continue; // a service may refuse line breaks in names
      assert.ok(res.status === 201 || res.status === 200, `POST /customers ${JSON.stringify(name)} answered ${res.status}`);
      const inv = await A.invoice({ customerId: res.json.id, lines: [line('Service', '1', '10.00')] });
      issued.push({ name: res.json.name, number: inv.number });
    }
    const rows = parseCsv((await A.get('/invoices/export.csv')).text);
    assert.strictEqual(rows.length, issued.length + 1, `expected ${issued.length} records after the header, the file has ${rows.length - 1}`);
    for (const row of rows) assert.strictEqual(row.length, 7, `a record has ${row.length} fields: ${JSON.stringify(row)}`);
    for (const { name, number } of issued) {
      const row = rows.find((r) => r[0] === number);
      assert.ok(row, `no record for ${number}`);
      assert.deepStrictEqual(row.slice(2), [name, '10.00', '2.30', '12.30', 'unpaid'], `the record for ${JSON.stringify(name)} is split or shifted`);
    }
  });
});
