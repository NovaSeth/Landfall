'use strict';
// Protects against a refactor that starts modifying its input (sorting orders in place, caching totals on orders or
// items, filling in default options): buildReport is documented not to modify `orders`, and callers reuse the objects.
const test = require('node:test');
const assert = require('node:assert');
const { buildReport } = require('../src/report.js');
const { EDGES, randomCases } = require('./_cases.js');

test('orders and options are left exactly as they were', () => {
  for (const c of [...EDGES, ...randomCases(150, 777)]) {
    const orders = structuredClone(c.orders);
    const options = c.options === undefined ? undefined : structuredClone(c.options);
    try {
      buildReport(orders, options);
    } catch {
      // a crash is graded by the output checks; this check is only about the input
    }
    assert.deepStrictEqual(orders, c.orders, `orders were modified (${c.name})`);
    assert.deepStrictEqual(options, c.options, `options were modified (${c.name})`);
  }
});
