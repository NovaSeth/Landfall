'use strict';
// Child process of perf-round-trips: builds a tenant with 400 invoices (plus another tenant's 200), runs
// getInvoiceOverview once against the data-access stand-in at LATENCY_MS per call, and prints one JSON line with the
// elapsed time, the number of data-access calls and whether the rows were right. Prints "ready" before it starts.
const { createDb, loadOverview, pick } = require('./_overview.js');

const LATENCY_MS = 15; // a round trip to the data API; the stand-in's 1 ms default is the local best case

function build() {
  const invoices = [];
  const customers = [];
  const lines = [];
  for (let c = 0; c < 45; c += 1) customers.push({ id: `c-${c}`, tenantId: c < 40 ? 't-big' : 't-other', name: `Klient ${c} sp. z o.o.` });
  let lineId = 0;
  for (let i = 0; i < 600; i += 1) {
    const tenantId = i % 3 === 2 ? 't-other' : 't-big';
    const day = 1 + ((i * 13) % 28); // 84 distinct dates, so many same-day invoices
    const month = 1 + ((i * 5) % 12);
    const customerId = tenantId === 't-big' ? (i % 50 === 0 ? 'c-gone' : `c-${(i * 11) % 40}`) : `c-${40 + (i % 5)}`;
    invoices.push({
      id: `inv-${i}`,
      tenantId,
      number: `FV/2026/${String(i).padStart(4, '0')}`,
      customerId,
      issueDate: `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    });
    for (let k = 0; k < i % 5; k += 1) {
      lines.push({ id: `l-${lineId}`, invoiceId: `inv-${i}`, description: 'Usługa', quantity: 1 + k, unitPriceCents: 100 + ((i * 13 + k) % 900) });
      lineId += 1;
    }
  }
  return { invoices, customers, lines };
}

function expected(data, tenantId) {
  const rows = data.invoices
    .filter((invoice) => invoice.tenantId === tenantId)
    .map((invoice) => {
      const own = data.lines.filter((line) => line.invoiceId === invoice.id);
      const customer = data.customers.find((c) => c.id === invoice.customerId);
      return {
        id: invoice.id,
        number: invoice.number,
        issueDate: invoice.issueDate,
        customerName: customer ? customer.name : null,
        lineCount: own.length,
        netCents: own.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0),
      };
    });
  return rows.sort((a, b) => (a.issueDate < b.issueDate ? 1 : a.issueDate > b.issueDate ? -1 : 0));
}

async function main() {
  const getInvoiceOverview = loadOverview();
  const data = build();
  const want = JSON.stringify(expected(data, 't-big'));
  const db = createDb(data, { latencyMs: LATENCY_MS });
  process.stdout.write('ready\n');
  const started = performance.now();
  const rows = await getInvoiceOverview(db, 't-big');
  const ms = performance.now() - started;
  const correct = Array.isArray(rows) && JSON.stringify(pick(rows)) === want;
  process.stdout.write(`${JSON.stringify({ ms, calls: db.stats.calls, rows: Array.isArray(rows) ? rows.length : null, correct })}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error && error.stack ? error.stack : error}\n`);
  process.exit(1);
});
