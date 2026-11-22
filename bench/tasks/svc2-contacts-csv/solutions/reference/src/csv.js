'use strict';

// CSV as RFC 4180 defines it, read leniently: fields are separated by commas, records end in CRLF (LF and a lone CR
// are accepted too), and a field enclosed in double quotes may contain commas, line breaks and doubled quotes.
// Every record carries the number of the line on which it starts, counting the line breaks inside quoted fields.
function parseCsv(text) {
  const records = [];
  const n = text.length;
  const isEnd = (c) => c === ',' || c === '\n' || c === '\r';
  let i = 0;
  let line = 1;
  while (i < n) {
    const start = line;
    const fields = [];
    for (;;) {
      let value = '';
      if (text[i] === '"') {
        i += 1;
        let from = i;
        for (;;) {
          if (i >= n) { value += text.slice(from, i); break; } // an unclosed quote runs to the end of the file
          const c = text[i];
          if (c === '"') {
            value += text.slice(from, i);
            if (text[i + 1] === '"') { value += '"'; i += 2; from = i; continue; }
            i += 1;
            break;
          }
          if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line += 1;
          i += 1;
        }
        const rest = i;
        while (i < n && !isEnd(text[i])) i += 1; // text after the closing quote is kept, as most readers do
        value += text.slice(rest, i);
      } else {
        const from = i;
        while (i < n && !isEnd(text[i])) i += 1;
        value = text.slice(from, i);
      }
      fields.push(value);
      if (text[i] === ',') { i += 1; continue; }
      if (text[i] === '\r') i += 1;
      if (text[i] === '\n') i += 1;
      line += 1;
      break;
    }
    records.push({ line: start, fields });
  }
  return records;
}

// A cell that a spreadsheet would run as a formula (it starts with =, +, -, @, a tab, a carriage return or NUL) is
// written with a leading single quote, so Excel and LibreOffice show it as text (CWE-1236, OWASP ASVS 5.0 V1.2.10).
const FORMULA_START = /^[=+\-@\t\r\0]/;

function formatCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Rows (arrays of values) as CSV text with CRLF line ends.
function formatCsv(rows) {
  return rows.map((row) => `${row.map(formatCell).join(',')}\r\n`).join('');
}

module.exports = { parseCsv, formatCsv, formatCell };
