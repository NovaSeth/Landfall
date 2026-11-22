'use strict';
// Pins the current behaviour of buildReport around its edge cases, so the refactor (and later ones) cannot change it.
const test = require('node:test');
const assert = require('node:assert');
const { buildReport } = require('../src/report.js');

const item = (qty, price) => ({ sku: 'SKU-1', qty, price });
const paid = (customer, price, extra = {}) => ({ id: 1, customer, date: '2026-01-10', status: 'paid', items: [item(1, price)], ...extra });
const body = (text) => text.split('\n').slice(1);

test('no orders', () => {
  assert.strictEqual(buildReport([]), 'Sales report by customer\nTotal: 0,00 PLN in 0 orders');
  assert.strictEqual(buildReport([], null), 'Sales report by customer\nTotal: 0,00 PLN in 0 orders');
});

test('names sort in code-unit order, so Polish initials come after Z and lower case after upper case', () => {
  const orders = ['Łucja Wąs', 'Zofia Zając', 'adam małysz', 'Adam Ćwik'].map((name) => paid(name, 100));
  assert.deepStrictEqual(body(buildReport(orders)).map((line) => line.split(':')[0]), ['Adam Ćwik', 'Zofia Zając', 'adam małysz', 'Łucja Wąs', 'Total']);
});

test('ties under the total sort keep first-seen order', () => {
  const orders = [paid('Zenon', 500), paid('Celina', 500), paid('Marek', 500)];
  assert.deepStrictEqual(body(buildReport(orders, { sort: 'total' })).map((line) => line.split(':')[0]), ['Zenon', 'Celina', 'Marek', 'Total']);
});

test('the discount is rounded half up on every line', () => {
  const order = { ...paid('Anna', 0), discountPct: 15, items: [item(3, 333), item(1, 5), item(1, 5)] };
  // 999 - 150 = 849, 5 - 1 = 4 twice: 857 grosze; one rounding on the total (1009 - 151) would give 858
  assert.strictEqual(body(buildReport([order]))[0], 'Anna: 8,57 PLN (1 order)');
  assert.strictEqual(body(buildReport([{ ...order, discountPct: 100 }]))[0], 'Anna: 0,00 PLN (1 order)');
  assert.strictEqual(body(buildReport([{ ...order, discountPct: -10 }]))[0], 'Anna: 10,09 PLN (1 order)');
});

test('a negative average halfway between two grosze rounds towards plus infinity', () => {
  const refund = (price) => ({ ...paid('Jan', price), status: 'refunded' });
  assert.deepStrictEqual(body(buildReport([refund(3), refund(2)], { includeRefunds: true })), ['Jan: -0,05 PLN (2 orders, avg -0,02 PLN)', 'Total: -0,05 PLN in 2 orders']);
});

test('large amounts get thousand separators and small ones a leading zero', () => {
  assert.strictEqual(body(buildReport([paid('Anna', 123456789012)]))[0], 'Anna: 1 234 567 890,12 PLN (1 order)');
  assert.strictEqual(body(buildReport([paid('Anna', 1005), paid('Anna', 1005)]))[0], 'Anna: 20,10 PLN (2 orders, avg 10,05 PLN)');
});

test('minTotal is applied before top, and top 0 means no limit', () => {
  const orders = [paid('A', 100), paid('B', 9000), paid('C', 8000), paid('D', 7000)];
  assert.deepStrictEqual(body(buildReport(orders, { minTotal: 5000, top: 2 })), ['B: 90,00 PLN (1 order)', 'C: 80,00 PLN (1 order)', '(2 groups not shown)', 'Total: 241,00 PLN in 4 orders']);
  assert.strictEqual(body(buildReport(orders, { top: 0 })).length, 5);
});

test('minTotal 0 hides only negative groups', () => {
  const orders = [{ ...paid('A', 1500), status: 'refunded' }, paid('B', 0)];
  assert.deepStrictEqual(body(buildReport(orders, { includeRefunds: true, minTotal: 0 })), ['B: 0,00 PLN (1 order)', '(1 group not shown)', 'Total: -15,00 PLN in 2 orders']);
});

test('unknown groupBy falls back to customer and an empty currency to PLN', () => {
  assert.strictEqual(buildReport([paid('Anna', 100)], { groupBy: 'week', currency: '' }), 'Sales report by customer\nAnna: 1,00 PLN (1 order)\nTotal: 1,00 PLN in 1 order');
});

test('the input is not modified', () => {
  const orders = [paid('B', 300), { ...paid('A', 200), discountPct: 10 }, { ...paid('A', 50), status: 'refunded' }];
  const options = { sort: 'total', includeRefunds: true, top: 1 };
  const snapshot = structuredClone({ orders, options });
  buildReport(orders, options);
  assert.deepStrictEqual({ orders, options }, snapshot);
});
