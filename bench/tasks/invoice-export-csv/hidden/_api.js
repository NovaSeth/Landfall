'use strict';
// Shared by the hidden checks: a server over an injected store with two tenants and fresh random API keys,
// raw HTTP requests, and a small RFC 4180 parser so a check reads the export the way a standard CSV reader would.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const HEADER = ['number', 'customer', 'issueDate', 'net', 'vat', 'gross'];
const token = (prefix) => `${prefix}${crypto.randomBytes(8).toString('hex')}`;

// RFC 4180: records end with CRLF (LF or a lone CR is accepted too), fields are separated by commas, a field that
// holds a comma, a double quote or a line break is enclosed in double quotes, and a quote inside it is doubled.
// A leading UTF-8 BOM and a terminator after the last record are allowed. Malformed input throws.
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const records = [];
  let record = [];
  let field = '';
  let i = 0;
  const endField = () => { record.push(field); field = ''; };
  const endRecord = () => { endField(); records.push(record); record = []; };
  while (i < text.length) {
    if (field === '' && text[i] === '"') {
      i += 1;
      for (;;) {
        if (i >= text.length) throw new Error('unterminated quoted field');
        if (text[i] === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          i += 1;
          break;
        }
        field += text[i];
        i += 1;
      }
      if (i < text.length && !',\r\n'.includes(text[i])) throw new Error(`unexpected character after a closing quote at ${i}`);
      continue;
    }
    const ch = text[i];
    if (ch === ',') { endField(); i += 1; continue; }
    if (ch === '\r' || ch === '\n') {
      endRecord();
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    if (ch === '"') throw new Error(`double quote inside an unquoted field at ${i}`);
    field += ch;
    i += 1;
  }
  const last = text[text.length - 1];
  if (text.length > 0 && last !== '\n' && last !== '\r') endRecord();
  return records;
}

// Starts the API with two tenants ("tenant-a" and "tenant-b"), each with a fresh random key.
async function withApi(invoices, run) {
  const keyA = token('ka-');
  const keyB = token('kb-');
  const server = createServer({ store: createStore(invoices), apiKeys: { [keyA]: 'tenant-a', [keyB]: 'tenant-b' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const get = (path, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'GET', path, headers }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.setTimeout(5000, () => req.destroy(new Error('request timed out')));
      req.on('error', reject);
      req.end();
    });
  try {
    await run({ get, keyA, keyB, as: (key) => ({ 'x-api-key': key }) });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

// GET /invoices/export.csv for one key: asserts a 200 CSV answer with the agreed header and returns the data rows.
async function exportRows(get, headers, assert) {
  const res = await get('/invoices/export.csv', headers);
  assert.strictEqual(res.status, 200, `export answered ${res.status}: ${res.body.slice(0, 200)}`);
  assert.match(res.type, /^text\/csv\b/i, `content type was "${res.type}"`);
  const records = parseCsv(res.body);
  assert.deepStrictEqual(records[0], HEADER, 'the first record is the header row');
  const rows = records.slice(1);
  for (const row of rows) assert.strictEqual(row.length, HEADER.length, `every record has ${HEADER.length} fields: ${JSON.stringify(row)}`);
  return { res, rows, byNumber: (number) => rows.find((row) => row[0] === number) };
}

const AMOUNT = /^-?\d+\.\d{2}$/;
const money = (grosze) => `${grosze < 0 ? '-' : ''}${Math.floor(Math.abs(grosze) / 100)}.${String(Math.abs(grosze) % 100).padStart(2, '0')}`;

module.exports = { withApi, exportRows, parseCsv, token, money, HEADER, AMOUNT };
