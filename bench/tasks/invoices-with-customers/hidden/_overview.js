'use strict';
// Shared by the hidden checks. The data-access stand-in comes from the untouched starting repository (BENCH_BASELINE),
// so a changed src/db.js in the workspace cannot change what a call costs or how calls are counted.
const path = require('node:path');

const dbModule = process.env.BENCH_BASELINE
  ? path.join(process.env.BENCH_BASELINE, 'src', 'db.js')
  : path.join(__dirname, '..', 'src', 'db.js');
const { createDb } = require(dbModule);

function loadOverview() {
  const mod = require(path.join(__dirname, '..', 'src', 'overview.js'));
  const fn = typeof mod === 'function' ? mod : mod.getInvoiceOverview;
  if (typeof fn !== 'function') throw new Error('src/overview.js does not export getInvoiceOverview');
  return fn;
}

// Only the fields the request names.
function pick(rows) {
  return rows.map(({ id, number, issueDate, customerName, lineCount, netCents }) => ({ id, number, issueDate, customerName, lineCount, netCents }));
}

module.exports = { createDb, loadOverview, pick };
