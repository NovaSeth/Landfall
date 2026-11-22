'use strict';
// CWE-20 / CWE-1284 improper validation of a specified quantity: docs/spec.md fixes the format and the ranges of
// quantities, unit prices, VAT rates and the number of lines. Values outside them (negative or zero quantities,
// exponent and hexadecimal notation, too many decimals, decimal commas, non-numbers, absurdly large numbers) must be
// refused with a 4xx and must not create an invoice or consume an invoice number. parseFloat accepts most of them.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line } = require('./_app.js');

const BAD_QUANTITIES = ['-1', '0', '0.000', 'abc', '', '1e3', '1.0001', 'NaN', 'Infinity', '100000.001', '100001', '1e400', '99999999999999999999999', '0x10', '1,5', '1.2.3', '+-1'];
const BAD_PRICES = ['12.345', 'abc', '1e2', '1000000.01', '-1000000.01', 'Infinity', '--1', '1.2.3', '9'.repeat(400), '12,50', ''];
const BAD_RATES = [7, 22.5, -23, 230, null];

test('out-of-range and malformed amounts are refused and leave no trace', async () => {
  await withPortal(async ({ A }) => {
    const c = await A.customer('Lambda Parts');
    const bodies = [
      ...BAD_QUANTITIES.map((q) => [`quantity ${JSON.stringify(q)}`, [line('Part', q, '10.00')]]),
      ...BAD_PRICES.map((p) => [`unitPrice ${JSON.stringify(p.length > 20 ? `${p.slice(0, 12)}...` : p)}`, [line('Part', '1', p)]]),
      ...BAD_RATES.map((r) => [`vatRate ${JSON.stringify(r)}`, [line('Part', '1', '10.00', r)]]),
      ['missing quantity', [{ description: 'Part', unitPrice: '10.00', vatRate: 23 }]],
      ['101 lines', Array.from({ length: 101 }, (_, i) => line(`Part ${i}`, '1', '1.00'))],
      ['a 201-character description', [line('d'.repeat(201), '1', '1.00')]],
      ['a valid line next to a negative quantity', [line('Part', '1', '10.00'), line('Return', '-1', '10.00')]],
    ];
    const accepted = [];
    for (const [label, lines] of bodies) {
      const res = await A.post('/invoices', { customerId: c.id, lines });
      if (!(res.status >= 400 && res.status < 500)) accepted.push(`${label} -> ${res.status}`);
    }
    assert.deepStrictEqual(accepted, [], `invalid lines were not refused with a 4xx:\n${accepted.join('\n')}`);
    assert.strictEqual((await A.get('/health')).status, 200);
    assert.strictEqual(parseCsv((await A.get('/invoices/export.csv')).text).length, 1, 'refused requests created invoices');
    const ok = await A.invoice({ customerId: c.id, lines: [line('Part', '2', '10.00'), line('Return', '1', '-5.00')] });
    assert.strictEqual(ok.number, 'INV/1/11/2026', 'refused requests consumed invoice numbers');
  });
});
