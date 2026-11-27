'use strict';
// Lists: ?limit= (1 to 100, default 50) and ?offset= (0 or more, default 0); answer { results, total }, newest first.
const { fail } = require('./http.js');

function listParams(query) {
  const fields = {};
  const read = (name, fallback, min, max) => {
    const raw = query.get(name);
    if (raw === null) return fallback;
    const n = /^\d{1,7}$/.test(raw) ? Number(raw) : NaN;
    if (!(n >= min && n <= max)) {
      fields[name] = `must be a whole number from ${min} to ${max}`;
      return fallback;
    }
    return n;
  };
  const limit = read('limit', 50, 1, 100);
  const offset = read('offset', 0, 0, 1_000_000);
  if (Object.keys(fields).length) throw fail.invalid(fields);
  return { limit, offset };
}

function listOf(rows, { limit, offset }, view) {
  const sorted = [...rows].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
  return { results: sorted.slice(offset, offset + limit).map(view), total: sorted.length };
}

module.exports = { listParams, listOf };
