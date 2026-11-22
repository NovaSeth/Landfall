'use strict';

// Issue records: the documented shape of a tracker issue, the conversion of untrusted tracker data into a record,
// and the queries the API answers.
const MAX_TITLE = 512;
const MAX_BODY = 65536;
const PAGE_SIZE = 50;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const isTime = (value) => typeof value === 'string' && ISO_UTC.test(value) && Number.isFinite(Date.parse(value));

// The stored record for one item of a tracker page, or null when the item does not have the documented shape.
// Only the eight documented fields are copied; anything else the tracker sends is dropped.
function toRecord(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return null;
  const { id, number, title, state, labels, author, updated_at: updatedAt, body } = item;
  if (!isPositiveInteger(id) || !isPositiveInteger(number)) return null;
  if (typeof title !== 'string' || title.length > MAX_TITLE) return null;
  if (state !== 'open' && state !== 'closed') return null;
  if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) return null;
  if (typeof author !== 'string' || !isTime(updatedAt)) return null;
  if (typeof body !== 'string' || body.length > MAX_BODY) return null;
  return { id, number, title, state, labels: [...new Set(labels)], author, updated_at: updatedAt, body };
}

const newestFirst = (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || b.id - a.id;

// One page of the issues that match { q, state, label }.
function search(records, { q, state, label, page }) {
  const needle = q ? q.toLowerCase() : null;
  const matching = records
    .filter((r) => (state ? r.state === state : true))
    .filter((r) => (label !== null ? r.labels.includes(label) : true))
    .filter((r) => (needle ? r.title.toLowerCase().includes(needle) || r.body.toLowerCase().includes(needle) : true))
    .sort(newestFirst);
  return { page, total: matching.length, items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
}

// Every label with the number of issues that carry it. A Map, because label names come from the tracker and may be
// anything, "__proto__" and "constructor" included.
function labelCounts(records) {
  const counts = new Map();
  for (const record of records) for (const label of record.labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

module.exports = { toRecord, search, labelCounts };
