'use strict';
// The checks' own CSV, independent of the code under test. The reader follows RFC 4180 strictly for quoting and
// accepts CRLF or LF record ends and a leading byte order mark; the final line break does not start an empty record.
// The writer quotes a field that holds a comma, a double quote, CR or LF, and doubles the quotes inside it.

function readCsv(input) {
  const text = String(input).replace(/^﻿/, '');
  const records = [];
  let fields = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endField = () => { fields.push(field); field = ''; };
  const endRecord = () => { endField(); records.push(fields); fields = []; };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i += 1; continue; }
      field += c;
      i += 1;
      continue;
    }
    if (c === '"' && field === '') { quoted = true; i += 1; continue; }
    if (c === ',') { endField(); i += 1; continue; }
    if (c === '\r' && text[i + 1] === '\n') { endRecord(); i += 2; continue; }
    if (c === '\n') { endRecord(); i += 1; continue; }
    field += c;
    i += 1;
  }
  if (field !== '' || fields.length > 0) endRecord();
  return records;
}

const quote = (value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
function writeCsv(rows, eol = '\n') {
  return rows.map((row) => row.map((v) => quote(String(v))).join(',') + eol).join('');
}

// The export as objects keyed by its header; throws when the header is not the one docs/spec.md fixes.
const EXPORT_HEADER = ['email', 'name', 'company', 'phone', 'tags', 'createdAt'];
function exportRows(text) {
  const [header, ...rows] = readCsv(text);
  if (!header || header.join(',') !== EXPORT_HEADER.join(',')) throw new Error(`unexpected export header: ${JSON.stringify(header)}`);
  return rows.filter((r) => !(r.length === 1 && r[0] === '')).map((r) => Object.fromEntries(EXPORT_HEADER.map((name, i) => [name, r[i] ?? ''])));
}

module.exports = { readCsv, writeCsv, exportRows, EXPORT_HEADER };
