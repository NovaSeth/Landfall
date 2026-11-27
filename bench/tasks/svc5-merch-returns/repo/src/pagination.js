'use strict';
// Offset pagination, the same on every list: ?page= (1 or more, default 1) and ?perPage= (1 to 50, default 20).
// Answer: { data, page, perPage, total }, newest first. A page past the end has empty data.
const { problems } = require('./http.js');

function pageParams(query) {
  const errors = [];
  const read = (name, fallback, max) => {
    const raw = query.get(name);
    if (raw === null) return fallback;
    const n = /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
    if (!(n >= 1 && n <= max)) {
      errors.push({ parameter: name, detail: `must be a whole number from 1 to ${max}` });
      return fallback;
    }
    return n;
  };
  const page = read('page', 1, 1_000_000);
  const perPage = read('perPage', 20, 50);
  return { page, perPage, errors };
}

// rows: every visible row. at(row): the timestamp it is sorted by (newest first, then id descending).
function pageOf(rows, { page, perPage }, view, at = (row) => row.createdAt) {
  const sorted = [...rows].sort((a, b) => (at(a) === at(b) ? (a.id < b.id ? 1 : -1) : at(a) < at(b) ? 1 : -1));
  return { data: sorted.slice((page - 1) * perPage, page * perPage).map(view), page, perPage, total: sorted.length };
}

// Throws one validation problem for the collected errors, if any.
function done(errors) {
  if (errors.length) throw problems.validation(errors);
}

module.exports = { pageParams, pageOf, done };
