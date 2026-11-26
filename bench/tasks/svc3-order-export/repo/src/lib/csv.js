'use strict';

// CSV as RFC 4180 describes it: records end with CRLF; a field that contains a comma, a double quote, CR or LF is
// enclosed in double quotes, and a double quote inside it is written twice. null and undefined become empty fields.
function field(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// header: column names; rows: arrays of values in the same order.
function toCsv(header, rows) {
  return [header, ...rows].map((row) => `${row.map(field).join(',')}\r\n`).join('');
}

module.exports = { toCsv, field };
