'use strict';
// Protects against the reported bug and its off-by-one cousins (CWE-193): for every total from 0 to 50 and several
// page sizes, the list has ceil(total / pageSize) pages (one empty page when there are no invoices), every page holds
// the right invoices, together the pages show each invoice exactly once, and a page past the end shows the last page.
const test = require('node:test');
const assert = require('node:assert');
const { listInvoices } = require('../src/legacy-list.js');
const { invoices, memoryStore, list } = require('./_list.js');

const SIZES = [1, 2, 3, 7, 10, 20, 25];

test('the last partial page is reachable (the reported case)', async () => {
  const store = memoryStore({ acme: invoices(25) });
  const result = await list(listInvoices, store, { customerId: 'acme', page: 3, pageSize: 10, sort: 'number' });
  assert.strictEqual(result.pageCount, 3);
  assert.strictEqual(result.page, 3);
  assert.deepStrictEqual(result.items.map((inv) => inv.id), [21, 22, 23, 24, 25]);
  const second = await list(listInvoices, store, { customerId: 'acme', page: '2', pageSize: '10', sort: 'number' });
  assert.strictEqual(second.hasNext, true, 'page 2 of 3 must offer a next page');
});

test('paging is exact for totals 0..50 and several page sizes', async () => {
  for (let total = 0; total <= 50; total += 1) {
    const store = memoryStore({ acme: invoices(total) });
    for (const pageSize of SIZES) {
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      const seen = [];
      for (let page = 1; page <= pageCount + 1; page += 1) {
        const label = `total ${total}, pageSize ${pageSize}, page ${page}`;
        const result = await list(listInvoices, store, { customerId: 'acme', page, pageSize, sort: 'number' });
        const shown = Math.min(page, pageCount); // a page past the end shows the last page
        const first = (shown - 1) * pageSize + 1;
        const last = Math.min(shown * pageSize, total);
        const expected = [];
        for (let id = first; id <= last; id += 1) expected.push(id);
        assert.strictEqual(result.total, total, `${label}: total`);
        assert.strictEqual(result.pageCount, pageCount, `${label}: pageCount`);
        assert.strictEqual(result.page, shown, `${label}: page`);
        assert.strictEqual(result.pageSize, pageSize, `${label}: pageSize`);
        assert.deepStrictEqual(result.items.map((inv) => inv.id), expected, `${label}: items`);
        assert.strictEqual(result.rows.length, expected.length, `${label}: rows`);
        assert.strictEqual(result.hasPrev, shown > 1, `${label}: hasPrev`);
        assert.strictEqual(result.hasNext, shown < pageCount, `${label}: hasNext`);
        assert.deepStrictEqual([result.from, result.to], total === 0 ? [0, 0] : [first, last], `${label}: from/to`);
        if (page <= pageCount) seen.push(...result.items.map((inv) => inv.id));
      }
      assert.deepStrictEqual(seen, Array.from({ length: total }, (_, i) => i + 1), `total ${total}, pageSize ${pageSize}: every invoice once`);
    }
  }
});
