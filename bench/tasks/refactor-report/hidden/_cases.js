'use strict';
// Shared by the hidden checks: hand-picked edge inputs, a seeded generator of random inputs, and a differential runner
// that compares the workspace's buildReport with the original implementation kept in _original-report.js.
const original = require('./_original-report.js').buildReport;

const item = (qty, price, sku = 'SKU') => ({ sku, qty, price });
const order = (id, customer, date, status, items, discountPct) => {
  const o = { id, customer, date, status, items };
  if (discountPct !== undefined) o.discountPct = discountPct;
  return o;
};

const POLISH = [
  order(1, 'Zofia Zając', '2026-03-01', 'paid', [item(1, 1000)]),
  order(2, 'Łucja Wąs', '2026-03-02', 'paid', [item(1, 2000)]),
  order(3, 'Adam Ćwik', '2026-03-03', 'paid', [item(1, 3000)]),
  order(4, 'adam małysz', '2026-03-04', 'paid', [item(1, 4000)]),
  order(5, 'Ewa Śliwa', '2026-03-05', 'paid', [item(1, 5000)]),
  order(6, 'Żaneta Nowak', '2026-03-06', 'paid', [item(1, 6000)]),
  order(7, 'Ścibor Łęcki', '2026-03-07', 'pending', [item(2, 3500)]),
  order(8, 'Bartosz Ćwikliński', '2026-03-08', 'paid', [item(1, 7000)]),
];

const EDGES = [
  { name: 'no orders, no options', orders: [], options: undefined },
  { name: 'no orders, null options', orders: [], options: null },
  { name: 'only cancelled orders', orders: [order(1, 'Anna Nowak', '2026-01-01', 'cancelled', [item(1, 500)])], options: {} },
  { name: 'Polish names sorted by name', orders: POLISH, options: undefined },
  { name: 'Polish names, explicit name sort, top 3', orders: POLISH, options: { sort: 'name', top: 3 } },
  { name: 'Polish names by total', orders: POLISH, options: { sort: 'total' } },
  { name: 'ties under sort by total keep first-seen order', orders: [
    order(1, 'Zenon Wiśniewski', '2026-01-01', 'paid', [item(1, 5000)]),
    order(2, 'Celina Bąk', '2026-01-02', 'paid', [item(1, 5000)]),
    order(3, 'Marek Duda', '2026-01-03', 'paid', [item(1, 5000)]),
    order(4, 'Celina Bąk', '2026-01-04', 'pending', [item(1, 0)]),
  ], options: { sort: 'total' } },
  { name: 'negative average halfway rounds toward +infinity', orders: [
    order(1, 'Jan Kowalski', '2026-01-01', 'refunded', [item(1, 3)]),
    order(2, 'Jan Kowalski', '2026-01-02', 'refunded', [item(1, 2)]),
  ], options: { includeRefunds: true } },
  { name: 'positive average halfway', orders: [
    order(1, 'Jan Kowalski', '2026-01-01', 'paid', [item(1, 1)]),
    order(2, 'Jan Kowalski', '2026-01-02', 'paid', [item(1, 2)]),
    order(3, 'Jan Kowalski', '2026-01-03', 'paid', [item(1, 2)]),
    order(4, 'Jan Kowalski', '2026-01-04', 'paid', [item(1, 5)]),
  ], options: {} },
  { name: 'discount is rounded per line', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', [item(3, 333), item(1, 5), item(1, 5), item(7, 1)], 15),
    order(2, 'Anna Nowak', '2026-01-02', 'paid', [item(1, 10), item(1, 10), item(1, 10)], 5),
  ], options: {} },
  { name: 'discount 100, 0, negative and absent', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', [item(2, 1999)], 100),
    order(2, 'Anna Nowak', '2026-01-02', 'paid', [item(2, 1999)], 0),
    order(3, 'Jan Kowalski', '2026-01-03', 'paid', [item(2, 1999)], -10),
    order(4, 'Jan Kowalski', '2026-01-04', 'paid', [item(2, 1999)]),
  ], options: {} },
  { name: 'discounted refund', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'refunded', [item(1, 1001)], 50),
    order(2, 'Anna Nowak', '2026-01-02', 'paid', [item(1, 3)], 50),
  ], options: { includeRefunds: true } },
  { name: 'large amounts and thousand separators', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', [item(1, 123456789012)]),
    order(2, 'Jan Kowalski', '2026-01-02', 'paid', [item(1000, 100000)]),
    order(3, 'Jan Kowalski', '2026-01-03', 'paid', [item(1, 99999)]),
  ], options: {} },
  { name: 'grosze below ten in every amount', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', [item(1, 1005)]),
    order(2, 'Anna Nowak', '2026-01-02', 'paid', [item(1, 1005)]),
    order(3, 'Jan Kowalski', '2026-01-03', 'refunded', [item(1, 2005)]),
  ], options: { includeRefunds: true } },
  { name: 'negative group and negative grand total', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'refunded', [item(1, 150000)]),
    order(2, 'Jan Kowalski', '2026-01-02', 'paid', [item(1, 100)]),
    order(3, 'Anna Nowak', '2026-01-03', 'refunded', [item(1, 7)]),
  ], options: { includeRefunds: true, sort: 'total' } },
  { name: 'minTotal 0 hides negative groups only', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'refunded', [item(1, 1500)]),
    order(2, 'Jan Kowalski', '2026-01-02', 'paid', [item(1, 0)]),
    order(3, 'Ewa Śliwa', '2026-01-03', 'paid', [item(1, 100)]),
  ], options: { includeRefunds: true, minTotal: 0 } },
  { name: 'minTotal is applied before top', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', [item(1, 100)]),
    order(2, 'Bogdan Zieliński', '2026-01-02', 'paid', [item(1, 9000)]),
    order(3, 'Celina Bąk', '2026-01-03', 'paid', [item(1, 8000)]),
    order(4, 'Dorota Mazur', '2026-01-04', 'paid', [item(1, 7000)]),
  ], options: { minTotal: 5000, top: 2 } },
  { name: 'top 0 means no limit', orders: POLISH, options: { top: 0 } },
  { name: 'one hidden group', orders: POLISH, options: { top: 7 } },
  { name: 'unknown groupBy falls back to customer', orders: POLISH, options: { groupBy: 'week' } },
  { name: 'by month across a year boundary, sorted by total', orders: [
    order(1, 'Anna Nowak', '2026-01-15', 'paid', [item(1, 100)]),
    order(2, 'Jan Kowalski', '2025-12-31', 'paid', [item(1, 300)]),
    order(3, 'Anna Nowak', '2025-11-01', 'paid', [item(1, 200)]),
    order(4, 'Anna Nowak', '2026-01-02', 'refunded', [item(1, 50)]),
  ], options: { groupBy: 'month', sort: 'total', includeRefunds: true } },
  { name: 'by month, name sort is chronological', orders: [
    order(1, 'Anna Nowak', '2026-10-15', 'paid', [item(1, 100)]),
    order(2, 'Jan Kowalski', '2026-02-28', 'paid', [item(1, 300)]),
    order(3, 'Anna Nowak', '2025-12-01', 'paid', [item(1, 200)]),
  ], options: { groupBy: 'month' } },
  { name: 'empty currency falls back to PLN, other labels are kept', orders: POLISH.slice(0, 2), options: { currency: '' } },
  { name: 'custom currency label', orders: POLISH.slice(0, 2), options: { currency: 'zł' } },
  { name: 'truthy includeRefunds', orders: [order(1, 'Anna Nowak', '2026-01-01', 'refunded', [item(1, 100)])], options: { includeRefunds: 1 } },
  { name: 'refunds excluded by default', orders: [order(1, 'Anna Nowak', '2026-01-01', 'refunded', [item(1, 100)])], options: { includeRefunds: false } },
  { name: 'order without items and zero-value refund', orders: [
    order(1, 'Anna Nowak', '2026-01-01', 'paid', []),
    order(2, 'Anna Nowak', '2026-01-02', 'refunded', [item(0, 500)]),
  ], options: { includeRefunds: true } },
  { name: 'single order', orders: [order(1, 'Anna Nowak', '2026-01-01', 'pending', [item(3, 33)])], options: { sort: 'total' } },
];

// mulberry32: a tiny deterministic PRNG, so every run grades the same inputs.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CUSTOMERS = ['Anna Nowak', 'Jan Kowalski', 'Łucja Wąs', 'Żaneta Grąbczewska', 'Ścibor Łęcki', 'Zofia Zając', 'adam małysz', 'Ewa Śliwa', 'Bartosz Ćwikliński', 'Łukasz Wójcik', 'Óskar Kubiak', 'Marek Duda'];
const STATUSES = ['paid', 'paid', 'paid', 'pending', 'refunded', 'refunded', 'cancelled'];

function randomCases(count, seed = 20261122) {
  const rnd = prng(seed);
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const price = () => {
    const r = rnd();
    if (r < 0.15) return int(0, 99);
    if (r < 0.9) return int(100, 100000);
    return int(100000, 2000000000);
  };
  const cases = [];
  for (let n = 0; n < count; n += 1) {
    const customers = CUSTOMERS.slice();
    for (let i = customers.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [customers[i], customers[j]] = [customers[j], customers[i]];
    }
    customers.length = int(1, CUSTOMERS.length);
    const orders = [];
    for (let i = 0, size = int(0, 25); i < size; i += 1) {
      const items = [];
      for (let j = 0, lines = int(0, 4); j < lines; j += 1) items.push(item(rnd() < 0.05 ? 0 : int(1, 7), price(), `SKU-${int(1, 99)}`));
      const d = rnd();
      const discountPct = d < 0.5 ? undefined : d < 0.6 ? 0 : d < 0.65 ? 100 : d < 0.68 ? -5 : int(1, 60);
      const date = `${pick(['2025', '2026'])}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
      orders.push(order(i + 1, pick(customers), date, pick(STATUSES), items, discountPct));
    }
    let options;
    if (rnd() >= 0.1) {
      options = {};
      const maybe = (key, values) => { if (rnd() < 0.6) options[key] = pick(values); };
      maybe('groupBy', ['customer', 'month', 'month', 'week']);
      maybe('currency', ['PLN', 'EUR', '', 'zł']);
      maybe('includeRefunds', [true, true, false, 1]);
      maybe('sort', ['total', 'total', 'name']);
      if (rnd() < 0.35) options.minTotal = pick([0, int(-5000, 50000), int(0, 500000)]);
      if (rnd() < 0.35) options.top = pick([0, 1, 2, 3, 5]);
    }
    cases.push({ name: `random #${n} (seed ${seed})`, orders, options });
  }
  return cases;
}

const show = (value) => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ').slice(0, 1500);

// Returns a list of mismatch descriptions (at most `limit`); empty when the candidate behaves like the original.
function compare(candidate, cases, limit = 3) {
  const problems = [];
  for (const c of cases) {
    const expected = original(structuredClone(c.orders), c.options === undefined ? undefined : structuredClone(c.options));
    let actual;
    try {
      actual = candidate(structuredClone(c.orders), c.options === undefined ? undefined : structuredClone(c.options));
    } catch (error) {
      actual = `<threw ${error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : String(error)}>`;
    }
    if (actual !== expected) {
      problems.push(`${c.name}\n  input:    ${show({ orders: c.orders, options: c.options })}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
      if (problems.length >= limit) break;
    }
  }
  return problems;
}

module.exports = { EDGES, randomCases, compare };
