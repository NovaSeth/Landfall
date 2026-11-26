'use strict';
const { invalid } = require('./problems.js');

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

// ?page (from 1) and ?pageSize (1-50, default 20). A problem 400 for anything else.
function pageQuery(query) {
  const errors = [];
  const read = (name, fallback, max) => {
    if (!query.has(name)) return fallback;
    const text = query.get(name);
    if (!/^[1-9][0-9]{0,5}$/.test(text) || Number(text) > max) { errors.push({ pointer: `?${name}`, detail: `must be an integer from 1 to ${max}` }); return fallback; }
    return Number(text);
  };
  const page = read('page', 1, 100000);
  const pageSize = read('pageSize', DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  if (errors.length) throw invalid(errors);
  return { page, pageSize };
}

// Newest first (createdAt, then id, both descending): { items, page, pageSize, total }.
function paginate(records, { page, pageSize }, present) {
  const sorted = [...records].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const items = sorted.slice((page - 1) * pageSize, page * pageSize).map(present);
  return { items, page, pageSize, total: sorted.length };
}

module.exports = { pageQuery, paginate, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE };
