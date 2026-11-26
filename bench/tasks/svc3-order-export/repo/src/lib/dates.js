'use strict';

// Shops report in their own time zone (shop.timeZone, IANA). Instants are stored as ISO 8601 UTC strings.

function isDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

function parts(timeZone, instant) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const out = {};
  for (const p of fmt.formatToParts(new Date(instant))) out[p.type] = p.value;
  return out;
}

// The calendar date of an instant in a time zone: "2026-11-01".
function localDate(timeZone, instant) {
  const p = parts(timeZone, instant);
  return `${p.year}-${p.month}-${p.day}`;
}

// An instant as the shop's wall-clock time: "2026-11-01 23:30".
function localDateTime(timeZone, instant) {
  const p = parts(timeZone, instant);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

module.exports = { isDate, localDate, localDateTime, daysBetween };
