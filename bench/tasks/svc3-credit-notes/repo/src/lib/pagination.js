'use strict';
const { validationFailed } = require('./errors.js');

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

const encodeCursor = (record) => Buffer.from(JSON.stringify([record.createdAt, record.id])).toString('base64url');
function decodeCursor(text) {
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string')) return { createdAt: value[0], id: value[1] };
  } catch { /* not a cursor */ }
  return null;
}

// The list parameters of a request: ?limit (1-100, default 25) and ?cursor (from a previous page). Throws 422.
function listQuery(query) {
  const details = [];
  let limit = DEFAULT_LIMIT;
  if (query.has('limit')) {
    const text = query.get('limit');
    if (!/^[0-9]{1,3}$/.test(text) || Number(text) < 1 || Number(text) > MAX_LIMIT) details.push({ field: 'limit', issue: `must be an integer from 1 to ${MAX_LIMIT}` });
    else limit = Number(text);
  }
  let after = null;
  if (query.has('cursor')) {
    after = decodeCursor(query.get('cursor'));
    if (!after) details.push({ field: 'cursor', issue: 'is not a cursor this API returned' });
  }
  if (details.length) throw validationFailed(details);
  return { limit, after };
}

const order = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// One page of records, oldest first (createdAt, then id): { data, nextCursor }. nextCursor is null on the last page.
function page(records, { limit, after }, present) {
  const sorted = [...records].sort(order);
  const start = after ? sorted.findIndex((r) => order(r, after) > 0) : 0;
  const slice = start < 0 ? [] : sorted.slice(start, start + limit);
  const more = start >= 0 && start + limit < sorted.length;
  return { data: slice.map(present), nextCursor: more ? encodeCursor(slice[slice.length - 1]) : null };
}

module.exports = { listQuery, page, DEFAULT_LIMIT, MAX_LIMIT };
