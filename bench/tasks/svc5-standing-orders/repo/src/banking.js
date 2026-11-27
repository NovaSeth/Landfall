'use strict';
// Banking helpers shared by the modules: amounts, IBANs, bank days.

// Amounts are decimal strings in the account currency: "125", "125.5" and "125.50" are the same amount, always
// answered as "125.50". At least 0.01, at most 999999999.99. Computations use integer cents.
const AMOUNT = /^(0|[1-9]\d{0,8})(\.\d{1,2})?$/;

function parseAmount(value) {
  if (typeof value !== 'string' || !AMOUNT.test(value)) return null;
  const [units, fraction = ''] = value.split('.');
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

const formatAmount = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

// An IBAN with valid check digits (ISO 13616, mod 97). Spaces are allowed on input; returns the compact upper-case
// form or null.
function parseIban(value) {
  if (typeof value !== 'string') return null;
  const iban = value.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const digits = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1 ? iban : null;
}

// Bank days are calendar days in Warsaw, where the bank is.
const BANK_TIME_ZONE = 'Europe/Warsaw';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: BANK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const bankDay = (ms) => dayFormat.format(new Date(ms));

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

module.exports = { parseAmount, formatAmount, parseIban, bankDay, isDate, addDays, BANK_TIME_ZONE };
