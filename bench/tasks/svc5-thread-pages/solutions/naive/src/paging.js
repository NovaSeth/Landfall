'use strict';
// "Load more" paging for every list of the forum. See docs/spec.md, "Paging".
//
// A cursor carries the state of the list being paged (which list, its filters, where the previous page ended), so
// that the next request repeats the same query and continues after the last item seen.

const encodeCursor = (state) => Buffer.from(JSON.stringify(state)).toString('base64url');
const decodeCursor = (text) => JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));

// One page of `items`, sorted by the ISO timestamp in `key` and then by the number in `seqKey` ('asc' oldest first,
// 'desc' newest first), starting after the position { after, afterSeq } the previous page ended with. Items of the
// same millisecond are told apart by their sequence number, so none is skipped. Returns { page, last }.
function pageOf(items, { key, seqKey, order, limit, after, afterSeq }) {
  const cmp = (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : a[seqKey] - b[seqKey]);
  const sign = order === 'asc' ? 1 : -1;
  const sorted = [...items].sort((a, b) => sign * cmp(a, b));
  const boundary = { [key]: after, [seqKey]: afterSeq };
  const rest = after === undefined ? sorted : sorted.filter((item) => sign * cmp(item, boundary) > 0);
  const page = rest.slice(0, limit);
  return { page, last: rest.length > limit ? page[page.length - 1] : null };
}

module.exports = { encodeCursor, decodeCursor, pageOf };
