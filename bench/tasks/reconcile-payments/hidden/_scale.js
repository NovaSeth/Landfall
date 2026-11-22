'use strict';
// Shared by perf-scale: a deterministic year-sized ledger (30 000 invoices, 30 000 transfers) and the answer it must
// produce. Amounts come from five subscription plans and four invoices in five are on the standard plan (README,
// section Data), so filtering pairs by amount alone does not make a nested loop fast. Every transfer targets at most
// one invoice, so the expected result is known by construction.
const N = 30_000;
const PLANS = [4900, 9900, 14900, 19900, 29900];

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

function shuffle(list, rand) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function buildLedger(seed = 20260415) {
  const rand = prng(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const day = () => {
    const d = new Date(Date.UTC(2026, 0, 1) + Math.floor(rand() * 365) * 86_400_000);
    return d.toISOString().slice(0, 10);
  };
  const invoices = [];
  for (let i = 1; i <= N; i += 1) {
    invoices.push({ number: `FV/${i}/2026`, customer: `Klient ${i % 4000}`, amount: rand() < 0.8 ? PLANS[0] : pick(PLANS), issuedOn: day() });
  }
  const targets = shuffle(invoices.map((_, i) => i), rand);
  const paying = [
    (n) => `Zapłata za fakturę ${n}`,
    (n) => `${n.toLowerCase()} abonament`,
    (n) => `Faktura nr ${n}, dziękujemy`,
    (n) => `(${n})`,
    (n) => `Opłata ${n}.`,
    (n) => n,
  ];
  const transfers = [];
  const expectedPaid = new Map();
  const expectedUnmatched = [];
  for (let j = 0; j < N; j += 1) {
    const id = `TR-${String(j).padStart(6, '0')}`;
    const invoice = invoices[targets[j]];
    let title;
    let amount = invoice.amount;
    if (j < 21_000) {
      title = pick(paying)(invoice.number);
      expectedPaid.set(invoice.number, id);
    } else {
      if (j < 25_500) {
        title = pick(paying)(invoice.number);
        amount = PLANS[(PLANS.indexOf(invoice.amount) + 1 + Math.floor(rand() * 4)) % PLANS.length];
      } else if (j < 27_000) {
        title = `Zapłata ${invoice.number}${pick(['0', '1', '/K', 'A'])}`; // a longer token: not this invoice
      } else if (j < 28_500) {
        title = `Opłata FV/${j}/2025`;
      } else {
        title = pick(['Przelew własny', 'Zwrot za zakupy', 'Czynsz za lokal', 'Wynagrodzenie']);
      }
      expectedUnmatched.push(id);
    }
    transfers.push({ id, date: day(), title, amount, sender: `Nadawca ${j % 5000}` });
  }
  shuffle(transfers, rand);
  return { invoices, transfers, expectedPaid, expectedUnmatched };
}

module.exports = { buildLedger, N };
