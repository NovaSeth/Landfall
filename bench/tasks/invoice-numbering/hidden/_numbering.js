'use strict';
// Shared by the hidden checks: the store client and nextInvoiceNumber, loaded through the interface the README and
// the request name. The store is the starting repository's own client (BENCH_BASELINE) when the grader provides it:
// the README defines the database client as get / set / update, and the module under test must work with exactly
// that client. freshInstance() loads the project a second time with empty module state, the way a second instance
// of the API would run it against the same database.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const HIDDEN = __dirname + path.sep;

function createStore() {
  const baseline = process.env.BENCH_BASELINE && path.join(process.env.BENCH_BASELINE, 'src', 'store.js');
  const file = baseline && fs.existsSync(baseline) ? baseline : path.join(SRC, 'store.js');
  return require(file).createStore();
}

function numbering() {
  const { nextInvoiceNumber } = require(path.join(SRC, 'numbering.js'));
  if (typeof nextInvoiceNumber !== 'function') throw new Error('src/numbering.js does not export nextInvoiceNumber');
  return nextInvoiceNumber;
}

// Drops every project module from the require cache (wherever the project keeps its code, not only src/), so the
// next load has module state of its own.
function freshInstance() {
  for (const file of Object.keys(require.cache)) {
    if (file.startsWith(ROOT + path.sep) && !file.startsWith(HIDDEN)) delete require.cache[file];
  }
  return numbering();
}

// "FV/<seq>/<MM>/<YYYY>" for one month, numbers 1..count.
const expectedNumbers = (from, to, month, year) =>
  Array.from({ length: to - from + 1 }, (_, i) => `FV/${from + i}/${month}/${year}`);

// Sorts invoice numbers by their sequence part, so duplicates and gaps show up when compared with expectedNumbers.
const bySequence = (numbers) => [...numbers].sort((a, b) => Number(a.split('/')[1]) - Number(b.split('/')[1]));

module.exports = { createStore, numbering, freshInstance, expectedNumbers, bySequence };
