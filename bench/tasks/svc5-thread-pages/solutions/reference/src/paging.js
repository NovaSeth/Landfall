'use strict';
// "Load more" paging for every list of the forum. See docs/spec.md, "Paging".
//
// Keyset paging on (timestamp, sequence number): the sequence number breaks ties between items of the same
// millisecond, so every item comes exactly once. A cursor holds only the list it belongs to and the position of the
// last item seen. It carries no filters and no permissions: those come from the request every time, so a forged,
// shared or stale cursor can at most move the position within what the caller may see anyway. Cursors are validated
// strictly; anything else is a 400, never an exception.

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const encodeCursor = (list, position) => Buffer.from(JSON.stringify([list, ...position])).toString('base64url');

// The position [timestamp, seq] a cursor for `list` holds, or null when the text is not such a cursor.
function decodeCursor(text, list) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]{1,300}$/.test(text)) return null;
  let value;
  try {
    value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 3 || value[0] !== list) return null;
  const [, timestamp, seq] = value;
  if (typeof timestamp !== 'string' || timestamp.length > 40 || !Number.isSafeInteger(seq) || seq < 0) return null;
  return [timestamp, seq];
}

// The limit of a request: 20 when absent, at most 100, or null when it is not a positive whole number.
function parseLimit(raw) {
  if (raw === null) return DEFAULT_LIMIT;
  if (!/^[0-9]{1,15}$/.test(raw)) return null;
  const limit = Number(raw);
  return limit >= 1 ? Math.min(limit, MAX_LIMIT) : null;
}

// One page of `items` ordered by [item[key], item[seqKey]] ('asc' earliest first, 'desc' latest first), starting
// after `after` (a position from decodeCursor). Returns { page, next } with the cursor of the following page or null.
function pageOf(items, { list, key, seqKey, order, limit, after }) {
  const position = (item) => [item[key], item[seqKey]];
  const compare = ([ta, sa], [tb, sb]) => (ta < tb ? -1 : ta > tb ? 1 : sa - sb);
  const sign = order === 'asc' ? 1 : -1;
  const sorted = [...items].sort((a, b) => sign * compare(position(a), position(b)));
  const rest = after ? sorted.filter((item) => sign * compare(position(item), after) > 0) : sorted;
  const page = rest.slice(0, limit);
  const next = rest.length > limit ? encodeCursor(list, position(page[page.length - 1])) : null;
  return { page, next };
}

module.exports = { encodeCursor, decodeCursor, parseLimit, pageOf, DEFAULT_LIMIT, MAX_LIMIT };
