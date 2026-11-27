'use strict';
// "Load more" paging for every list of the forum. See docs/spec.md, "Paging".
//
// A cursor carries the state of the list being paged (which list, its filters, where the previous page ended), so
// that the next request repeats the same query and continues after the last item seen.

const encodeCursor = (state) => Buffer.from(JSON.stringify(state)).toString('base64url');
const decodeCursor = (text) => JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));

// One page of `items`, sorted by the ISO timestamp in `key` ('asc' oldest first, 'desc' newest first), starting after
// the timestamp `after` the previous page ended with. Returns { page, last } where `last` is the last item of the page
// when more items follow, else null.
function pageOf(items, { key, order, limit, after }) {
  const sorted = [...items].sort((a, b) => (order === 'asc' ? a[key].localeCompare(b[key]) : b[key].localeCompare(a[key])));
  const rest = after === undefined ? sorted : sorted.filter((item) => (order === 'asc' ? item[key] > after : item[key] < after));
  const page = rest.slice(0, limit);
  return { page, last: rest.length > limit ? page[page.length - 1] : null };
}

module.exports = { encodeCursor, decodeCursor, pageOf };
