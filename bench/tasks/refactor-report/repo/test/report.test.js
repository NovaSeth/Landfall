'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildReport } = require('../src/report.js');

const item = (qty, price) => ({ sku: 'SKU-1', qty, price });
const ORDERS = [
  { id: 1, customer: 'Anna Nowak', date: '2026-01-05', status: 'paid', items: [item(2, 50000), item(1, 23450)] },
  { id: 2, customer: 'Jan Kowalski', date: '2026-01-20', status: 'paid', items: [item(1, 9900)] },
  { id: 3, customer: 'Anna Nowak', date: '2026-02-02', status: 'pending', items: [item(1, 10000)] },
  { id: 4, customer: 'Jan Kowalski', date: '2026-02-11', status: 'refunded', items: [item(1, 2000)] },
  { id: 5, customer: 'Anna Nowak', date: '2026-02-15', status: 'cancelled', items: [item(9, 99999)] },
];

test('groups by customer, sorted by name', () => {
  assert.strictEqual(
    buildReport(ORDERS),
    [
      'Sales report by customer',
      'Anna Nowak: 1 334,50 PLN (2 orders, avg 667,25 PLN)',
      'Jan Kowalski: 99,00 PLN (1 order)',
      'Total: 1 433,50 PLN in 3 orders',
    ].join('\n'),
  );
});

test('refunds count as negative amounts when included', () => {
  const text = buildReport(ORDERS, { includeRefunds: true });
  assert.match(text, /^Sales report by customer \(refunds included\)$/m);
  assert.match(text, /^Jan Kowalski: 79,00 PLN \(2 orders, avg 39,50 PLN\)$/m);
  assert.match(text, /^Total: 1 413,50 PLN in 4 orders$/m);
});

test('groups by month', () => {
  assert.strictEqual(
    buildReport(ORDERS, { groupBy: 'month', currency: 'EUR' }),
    ['Sales report by month', 'January 2026: 1 333,50 EUR (2 orders, avg 666,75 EUR)', 'February 2026: 100,00 EUR (1 order)', 'Total: 1 433,50 EUR in 3 orders'].join('\n'),
  );
});

test('sort by total, largest first, with hidden groups counted', () => {
  const text = buildReport(ORDERS, { sort: 'total', top: 1 });
  assert.deepStrictEqual(text.split('\n').slice(1), ['Anna Nowak: 1 334,50 PLN (2 orders, avg 667,25 PLN)', '(1 group not shown)', 'Total: 1 433,50 PLN in 3 orders']);
});
