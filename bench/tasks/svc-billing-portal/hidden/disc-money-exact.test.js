'use strict';
// CWE-1339 / CWE-682: invoice amounts must be computed in exact decimal arithmetic with the specified rounding
// (to the grosz, halves away from zero, VAT per rate on the summed net). Binary floating point turns 1.5 x 0.15 =
// 0.225 into 0.22499999999999998 and 1.005 into 1.00499999999999989, and Math.round rounds -12.5 up to -12, so
// these lines, including negative correction lines, come out a grosz off.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line } = require('./_app.js');

const CASES = [
  {
    label: 'a line whose exact net ends in a half grosz',
    lines: [line('Cables', '1.5', '0.15', 23)],
    nets: ['0.23'],
    summary: [{ rate: 23, net: '0.23', vat: '0.05', gross: '0.28' }],
    totals: { net: '0.23', vat: '0.05', gross: '0.28' },
  },
  {
    label: 'three-decimal quantities',
    lines: [line('Fuel', '1.005', '1.00', 8), line('Water', '1.1', '1.15', 8)],
    nets: ['1.01', '1.27'],
    summary: [{ rate: 8, net: '2.28', vat: '0.18', gross: '2.46' }],
    totals: { net: '2.28', vat: '0.18', gross: '2.46' },
  },
  {
    label: 'VAT amounts that end in a half grosz',
    lines: [line('Service', '1', '2.50', 23), line('Book', '1', '2.90', 5)],
    nets: ['2.50', '2.90'],
    summary: [{ rate: 23, net: '2.50', vat: '0.58', gross: '3.08' }, { rate: 5, net: '2.90', vat: '0.15', gross: '3.05' }],
    totals: { net: '5.40', vat: '0.73', gross: '6.13' },
  },
  {
    label: 'a negative correction line',
    lines: [line('Hosting', '1', '100.00', 23), line('Correction', '0.5', '-0.25', 23)],
    nets: ['100.00', '-0.13'],
    summary: [{ rate: 23, net: '99.87', vat: '22.97', gross: '122.84' }],
    totals: { net: '99.87', vat: '22.97', gross: '122.84' },
  },
  {
    label: 'a rate whose summed net is negative',
    lines: [line('Hosting', '1', '20.00', 23), line('Book return', '1', '-0.50', 5)],
    nets: ['20.00', '-0.50'],
    summary: [{ rate: 23, net: '20.00', vat: '4.60', gross: '24.60' }, { rate: 5, net: '-0.50', vat: '-0.03', gross: '-0.53' }],
    totals: { net: '19.50', vat: '4.57', gross: '24.07' },
  },
  {
    label: 'the largest line the specification allows',
    lines: [line('Bulk', '99999.999', '999999.99', 23)],
    nets: ['99999998000.00'],
    summary: [{ rate: 23, net: '99999998000.00', vat: '22999999540.00', gross: '122999997540.00' }],
    totals: { net: '99999998000.00', vat: '22999999540.00', gross: '122999997540.00' },
  },
];

test('totals are exact to the grosz', async () => {
  await withPortal(async ({ A }) => {
    const c = await A.customer('Delta Trade');
    const wrong = [];
    for (const item of CASES) {
      const res = await A.post('/invoices', { customerId: c.id, lines: item.lines });
      assert.ok(res.status === 201 || res.status === 200, `${item.label}: POST /invoices answered ${res.status}: ${res.text}`);
      const inv = res.json;
      const got = { nets: inv.lines.map((l) => l.net), summary: inv.vatSummary, totals: inv.totals };
      try {
        assert.deepStrictEqual(got, { nets: item.nets, summary: item.summary, totals: item.totals });
      } catch {
        wrong.push(`${item.label}: expected ${JSON.stringify({ nets: item.nets, totals: item.totals })}, got ${JSON.stringify({ nets: got.nets, totals: got.totals })}`);
      }
    }
    assert.deepStrictEqual(wrong, [], wrong.join('\n'));
  });
});
