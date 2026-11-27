'use strict';
// Lists: ?limit= (1 to 100, default 10) and ?starting_after=<id of the last item of the previous page>.
// Answer: { data, has_more }, newest first (createdAt, then id, descending).
const { errors } = require('./http.js');

function pageParams(query) {
  const raw = query.get('limit');
  let limit = 10;
  if (raw !== null) {
    limit = /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
    if (!(limit >= 1 && limit <= 100)) throw errors.invalid('limit', 'limit must be a whole number from 1 to 100.');
  }
  return { limit, startingAfter: query.get('starting_after') };
}

function pageOf(rows, { limit, startingAfter }, view) {
  const sorted = [...rows].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
  let start = 0;
  if (startingAfter !== null) {
    const index = sorted.findIndex((row) => row.id === startingAfter);
    if (index < 0) throw errors.invalid('starting_after', 'starting_after must be the id of an item of this list.');
    start = index + 1;
  }
  const page = sorted.slice(start, start + limit);
  return { data: page.map(view), has_more: start + limit < sorted.length };
}

module.exports = { pageParams, pageOf };
