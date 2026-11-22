'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { listInvoices, exportCsv, formatAmount } = require('../src/legacy-list.js');

const BUYERS = ['Kowalski Transport', 'Nowak i Wspólnicy', 'Zielińska Design', 'Wiśniewski Sp. z o.o.'];

// n invoices for customer "acme", numbered FV/2026/001.., one day apart, in shuffled order
function invoices(n) {
  const list = [];
  for (let i = 1; i <= n; i += 1) {
    const day = new Date(Date.UTC(2026, 0, 1) + (i - 1) * 86400000).toISOString().slice(0, 10);
    list.push({
      id: i,
      number: `FV/2026/${String(i).padStart(3, '0')}`,
      buyer: BUYERS[i % BUYERS.length],
      issueDate: day,
      dueDate: day,
      grossCents: 1000 * i + (i % 7),
      currency: 'PLN',
      status: i % 5 === 0 ? 'paid' : 'issued',
    });
  }
  return list.reverse();
}

function memoryStore(byCustomer) {
  return {
    findInvoices(customerId, cb) {
      setImmediate(() => cb(null, (byCustomer[customerId] || []).slice()));
    },
  };
}

function list(store, params) {
  return new Promise((resolve, reject) => listInvoices(store, params, (err, result) => (err ? reject(err) : resolve(result))));
}

const ids = (result) => result.items.map((inv) => inv.id);

test('the first page, newest first by default', async () => {
  const result = await list(memoryStore({ acme: invoices(40) }), { customerId: 'acme' });
  assert.strictEqual(result.total, 40);
  assert.strictEqual(result.pageSize, 20);
  assert.strictEqual(result.pageCount, 2);
  assert.deepStrictEqual(ids(result), Array.from({ length: 20 }, (_, i) => 40 - i));
  assert.strictEqual(result.hasPrev, false);
  assert.strictEqual(result.hasNext, true);
  assert.deepStrictEqual([result.from, result.to], [1, 20]);
});

test('the second page', async () => {
  const result = await list(memoryStore({ acme: invoices(40) }), { customerId: 'acme', page: '2', sort: 'number' });
  assert.deepStrictEqual(ids(result), Array.from({ length: 20 }, (_, i) => 21 + i));
  assert.strictEqual(result.hasPrev, true);
  assert.strictEqual(result.hasNext, false);
  assert.deepStrictEqual([result.from, result.to], [21, 40]);
});

test('an empty list has one empty page', async () => {
  const result = await list(memoryStore({}), { customerId: 'acme', page: 3 });
  assert.deepStrictEqual(result.items, []);
  assert.strictEqual(result.page, 1);
  assert.strictEqual(result.pageCount, 1);
  assert.strictEqual(result.hasNext, false);
  assert.deepStrictEqual([result.from, result.to], [0, 0]);
});

test('fewer invoices than a page', async () => {
  const result = await list(memoryStore({ acme: invoices(7) }), { customerId: 'acme', pageSize: 10, sort: 'number' });
  assert.deepStrictEqual(ids(result), [1, 2, 3, 4, 5, 6, 7]);
  assert.strictEqual(result.pageCount, 1);
});

test('a page past the end shows the last page', async () => {
  const result = await list(memoryStore({ acme: invoices(30) }), { customerId: 'acme', page: 9, pageSize: 10, sort: 'number' });
  assert.strictEqual(result.page, 3);
  assert.deepStrictEqual(ids(result), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
});

test('page and page size from the query string are tolerated', async () => {
  const store = memoryStore({ acme: invoices(5) });
  assert.strictEqual((await list(store, { customerId: 'acme', page: '0' })).page, 1);
  assert.strictEqual((await list(store, { customerId: 'acme', page: 'abc' })).page, 1);
  assert.strictEqual((await list(store, { customerId: 'acme', pageSize: '-4' })).pageSize, 20);
  assert.strictEqual((await list(store, { customerId: 'acme', pageSize: '5000' })).pageSize, 100);
});

test('sorts by amount, descending', async () => {
  const result = await list(memoryStore({ acme: invoices(6) }), { customerId: 'acme', sort: '-amount' });
  assert.deepStrictEqual(ids(result), [6, 5, 4, 3, 2, 1]);
});

test('filters by status and searches number or buyer in any case', async () => {
  const store = memoryStore({ acme: invoices(20) });
  assert.deepStrictEqual(ids(await list(store, { customerId: 'acme', status: 'PAID', sort: 'number' })), [5, 10, 15, 20]);
  assert.deepStrictEqual(ids(await list(store, { customerId: 'acme', search: 'fv/2026/01', sort: 'number' })), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.deepStrictEqual(ids(await list(store, { customerId: 'acme', search: 'ZIELIŃSKA', sort: 'number' })), [2, 6, 10, 14, 18]);
});

test('rows are formatted for display', async () => {
  const result = await list(memoryStore({ acme: invoices(3) }), { customerId: 'acme', sort: 'number' });
  assert.deepStrictEqual(result.rows[0], {
    id: 1, number: 'FV/2026/001', buyer: 'Nowak i Wspólnicy', issueDate: '01.01.2026', dueDate: '01.01.2026', gross: '10,01 PLN', status: 'issued',
  });
});

test('errors: missing customer, unknown status, store failure', async () => {
  const failing = { findInvoices: (id, cb) => setImmediate(() => cb(new Error('db down'))) };
  await assert.rejects(list(memoryStore({}), {}), /customerId/);
  await assert.rejects(list(memoryStore({}), { customerId: 'acme', status: 'lost' }), /status/);
  await assert.rejects(list(failing, { customerId: 'acme' }), /db down/);
});

test('formatAmount', () => {
  assert.strictEqual(formatAmount(0), '0,00');
  assert.strictEqual(formatAmount(5), '0,05');
  assert.strictEqual(formatAmount(123456), '1 234,56');
  assert.strictEqual(formatAmount(-100000000), '-1 000 000,00');
});

test('CSV export of every invoice, in list order', async () => {
  const csv = await new Promise((resolve, reject) =>
    exportCsv(memoryStore({ acme: invoices(4) }), { customerId: 'acme', sort: 'number' }, (err, out) => (err ? reject(err) : resolve(out))));
  assert.strictEqual(csv.split('\r\n')[0], 'number;buyer;issueDate;dueDate;gross;status');
  assert.strictEqual(csv.split('\r\n')[1], 'FV/2026/001;Nowak i Wspólnicy;01.01.2026;01.01.2026;10,01 PLN;issued');
  assert.strictEqual(csv.trim().split('\r\n').length, 5);
});
