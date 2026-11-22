'use strict';

// CSV per RFC 4180: comma-separated fields, CRLF after every record, and a field holding a comma, a double quote or
// a line break is enclosed in double quotes with inner quotes doubled.
function csvField(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(records) {
  return records.map((record) => `${record.map(csvField).join(',')}\r\n`).join('');
}

// Free text that a spreadsheet would read as a formula (=, +, -, @, or a leading tab or CR in front of one) gets a
// leading apostrophe so it stays text (CWE-1236, OWASP "CSV Injection"). Only for text columns: numbers stay numbers.
function textCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text;
}

// Integer grosze as zloty with two decimals and a dot, without floating point: -2300 -> "-23.00".
function money(grosze) {
  const abs = Math.abs(grosze);
  return `${grosze < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

module.exports = { toCsv, textCell, money };
