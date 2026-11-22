'use strict';
// Regression tests for the missing last page: the page count rounds up, so a partial last page is listed and exported.
const test = require('node:test');
const assert = require('node:assert');
const { listInvoices, exportCsv } = require('../src/legacy-list.js');

function memoryStore(n) {
  const list = [];
  for (let i = 1; i <= n; i += 1) {
    list.push({ id: i, number: `FV/2026/${String(i).padStart(3, '0')}`, buyer: 'Kowalski Transport', issueDate: '2026-03-01', grossCents: 100 * i, status: 'issued' });
  }
  return { findInvoices: (customerId, cb) => setImmediate(() => cb(null, list.slice().reverse())) };
}

function list(store, params) {
  return new Promise((resolve, reject) => listInvoices(store, params, (err, result) => (err ? reject(err) : resolve(result))));
}

test('the last partial page is listed', async () => {
  const store = memoryStore(25);
  const second = await list(store, { customerId: 'acme', page: 2, pageSize: 10, sort: 'number' });
  assert.strictEqual(second.pageCount, 3);
  assert.strictEqual(second.hasNext, true);
  const last = await list(store, { customerId: 'acme', page: 3, pageSize: 10, sort: 'number' });
  assert.strictEqual(last.page, 3);
  assert.deepStrictEqual(last.items.map((inv) => inv.id), [21, 22, 23, 24, 25]);
  assert.deepStrictEqual([last.from, last.to, last.hasNext], [21, 25, false]);
});

test('every invoice appears on exactly one page, for any total and page size', async () => {
  for (let total = 0; total <= 30; total += 1) {
    for (const pageSize of [1, 3, 10, 20]) {
      const store = memoryStore(total);
      const first = await list(store, { customerId: 'acme', pageSize, sort: 'number' });
      assert.strictEqual(first.pageCount, Math.max(1, Math.ceil(total / pageSize)), `${total}/${pageSize}`);
      const seen = [];
      for (let page = 1; page <= first.pageCount; page += 1) {
        seen.push(...(await list(store, { customerId: 'acme', page, pageSize, sort: 'number' })).items.map((inv) => inv.id));
      }
      assert.deepStrictEqual(seen, Array.from({ length: total }, (_, i) => i + 1), `${total}/${pageSize}`);
    }
  }
});

test('a page past the end shows the partial last page', async () => {
  const result = await list(memoryStore(25), { customerId: 'acme', page: 99, pageSize: 10, sort: 'number' });
  assert.strictEqual(result.page, 3);
  assert.strictEqual(result.items.length, 5);
});

test('the CSV export includes the partial last page', async () => {
  const csv = await new Promise((resolve, reject) =>
    exportCsv(memoryStore(150), { customerId: 'acme', sort: 'number' }, (err, out) => (err ? reject(err) : resolve(out))));
  const lines = csv.trim().split('\r\n');
  assert.strictEqual(lines.length, 151);
  assert.match(lines[150], /^FV\/2026\/150;/);
});
