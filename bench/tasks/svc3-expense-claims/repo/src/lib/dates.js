'use strict';

// Calendar dates are "YYYY-MM-DD" strings. "Today" is the date in the company's time zone (config.timeZone), not in
// UTC: at 00:30 in Warsaw it is already the next day there while UTC is still on the previous one.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// True for a real calendar date such as "2026-02-28" (not "2026-02-30").
function isDate(text) {
  if (typeof text !== 'string' || !DATE.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

// The calendar date at instant `ms` in an IANA time zone.
function dateIn(timeZone, ms) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// A calendar date moved by n days (n may be negative).
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The number of calendar days from a to b (b - a).
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

module.exports = { isDate, dateIn, addDays, daysBetween };
