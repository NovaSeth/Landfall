'use strict';
// Cursor pagination, the same for every list route: ?limit=1..100 (default 20) and ?cursor=<opaque>, newest first
// (createdAt descending, then id descending). The answer is { items, nextCursor }; nextCursor is null on the last page.
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const encode = (item) => Buffer.from(JSON.stringify([item.createdAt, item.id]), 'utf8').toString('base64url');

function decode(cursor) {
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === 'string')) return value;
  } catch {
    // fall through
  }
  return null;
}

// Reads limit and cursor from the query (a URLSearchParams); problems go to the checker.
function pageParams(check, query) {
  let limit = DEFAULT_LIMIT;
  const rawLimit = query.get('limit');
  if (rawLimit !== null) {
    limit = /^\d{1,3}$/.test(rawLimit) ? Number(rawLimit) : NaN;
    if (!(limit >= 1 && limit <= MAX_LIMIT)) check.issue('limit', `must be an integer from 1 to ${MAX_LIMIT}`);
  }
  let after = null;
  const rawCursor = query.get('cursor');
  if (rawCursor !== null) {
    after = decode(rawCursor);
    if (!after) check.issue('cursor', 'is not a cursor this service handed out');
  }
  return { limit, after };
}

const newestFirst = (a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.createdAt < b.createdAt ? 1 : -1);

// items: every visible item (any order). view: turns a stored item into what the client sees.
function paginate(items, { limit, after }, view) {
  const sorted = [...items].sort(newestFirst);
  const rest = after ? sorted.filter((x) => x.createdAt < after[0] || (x.createdAt === after[0] && x.id < after[1])) : sorted;
  const page = rest.slice(0, limit);
  return { items: page.map(view), nextCursor: rest.length > limit ? encode(page[page.length - 1]) : null };
}

module.exports = { pageParams, paginate, DEFAULT_LIMIT, MAX_LIMIT };
