'use strict';

const CATEGORIES = ['bags', 'umbrellas', 'phones', 'keys', 'clothing', 'documents', 'other'];
const STATUSES = ['held', 'claimed', 'disposed'];
const STATION = /^[A-Z]{3}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function canSee(user, station) {
  return user.role === 'supervisor' || user.stations.includes(station);
}

// The stations a search covers when none is asked for: null (any station) for supervisors.
function defaultStations(user) {
  return user.role === 'supervisor' ? null : [...user.stations];
}

// filter: { categories: string[] | null, statuses: string[], stations: string[] | null, q: lower-case string | null }
// null means "any".
function matches(item, filter) {
  if (filter.categories && !filter.categories.includes(item.category)) return false;
  if (!filter.statuses.includes(item.status)) return false;
  if (filter.stations && !filter.stations.includes(item.station)) return false;
  if (filter.q && !item.description.toLowerCase().includes(filter.q)) return false;
  return true;
}

// Newest first, then the highest id first.
function searchOrder(a, b) {
  if (a.foundAt !== b.foundAt) return a.foundAt < b.foundAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function search(items, filter) {
  return items.filter((item) => matches(item, filter)).sort(searchOrder);
}

function csvField(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(items) {
  const fields = ['id', 'category', 'description', 'station', 'foundAt', 'status'];
  return [fields.join(','), ...items.map((item) => fields.map((f) => csvField(item[f])).join(','))].map((line) => `${line}\r\n`).join('');
}

function today(clock) {
  return new Date(clock.now()).toISOString().slice(0, 10);
}

// Whole days from date `from` to date `to` (both YYYY-MM-DD).
function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

module.exports = { CATEGORIES, STATUSES, STATION, canSee, defaultStations, matches, search, toCsv, today, daysBetween };
