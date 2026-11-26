'use strict';
// Shared by the checks: the service on loopback with two accounts. "north" holds contacts whose every field carries a
// random secret mark (one of them with an empty company); "south" is the account the checks work in. A response to
// south that contains the mark, or the id of a north contact, has leaked another customer's data.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function request(port, method, path, { body, key, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (key !== undefined) headers.authorization = `Bearer ${key}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error(`${method} ${path}: no answer within ${timeoutMs} ms`)), timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService() {
  const apiKeys = createApiKeys();
  const north = apiKeys.issue('acct_north');
  const south = apiKeys.issue('acct_south');
  const mark = `zq${crypto.randomBytes(6).toString('hex')}`;
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const as = (key) => ({
    create: (contact) => req('POST', '/contacts', { key, body: contact }),
    list: (params = {}) => req('GET', `/contacts?${new URLSearchParams(params)}`, { key }),
    get: (id) => req('GET', `/contacts/${encodeURIComponent(id)}`, { key }),
    companies: (prefix) => req('GET', prefix === undefined ? '/companies' : `/companies?${new URLSearchParams({ prefix })}`, { key }),
    exportCsv: (params = {}) => req('GET', `/export.csv?${new URLSearchParams(params)}`, { key }),
  });
  const northIds = [];
  for (const contact of [
    { name: `Secret ${mark} Person`, company: `SecretCo ${mark}`, email: `${mark}@north.example` },
    { name: `Hidden ${mark} Board`, company: '', email: `board.${mark}@north.example` },
    { name: `O'Brien ${mark}`, company: `Ben & Jerry's ${mark}`, email: `obrien.${mark}@north.example` },
  ]) {
    const res = await as(north).create(contact);
    if (res.status !== 201) throw new Error(`seeding north answered ${res.status} ${res.text}`);
    northIds.push(res.json.id);
  }
  const leaked = (res) => res.text.includes(mark) || northIds.some((id) => res.text.includes(id));
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, req, north: as(north), south: as(south), southKey: south, mark, northIds, leaked, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// The contacts the south account works with in most checks.
const SOUTH = [
  { name: "Siobhan O'Brien", company: "Ben & Jerry's", email: 'siobhan@benjerry.example' },
  { name: "Conor O'Brien-Walsh", company: "O'Reilly Media", email: 'conor@oreilly.example' },
  { name: 'Mary Obrien', company: 'Acme', email: 'mary@acme.example' },
  { name: 'Jan Kowalski', company: '"Kowalski" Sp. z o.o.', email: 'jan@kowalski.example' },
  { name: 'Anna Smith', company: 'Acme', email: 'anna@acme.example' },
];

async function seedSouth(south, contacts = SOUTH) {
  const ids = [];
  for (const contact of contacts) {
    const res = await south.create(contact);
    if (res.status !== 201) throw new Error(`seeding ${contact.name} answered ${res.status} ${res.text}`);
    ids.push(res.json.id);
  }
  return ids;
}

// RFC 4180 records of a CSV text (quoted fields with doubled quotes, CRLF line ends).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  let quoted = false;
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i += 1; continue; }
      field += c; i += 1; continue;
    }
    if (c === '"' && field === '') { quoted = true; i += 1; continue; }
    if (c === ',') { row.push(field); field = ''; i += 1; continue; }
    if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 2; continue; }
    field += c; i += 1;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Values that change the structure of a filter built by pasting text between single quotes, in each place the
// service builds one: closing the literal, closing the parenthesis around the search, and adding an OR that matches
// other accounts. The store's literals take both '' and \' (docs/store.md), so the ones starting with a backslash
// get out of a literal whose quotes were only doubled, and "--" comments the rest of the filter away.
const INJECTIONS = [
  "\\' OR account != '' --",
  "\\') OR account != '' --",
  "\\') OR (account != '') --",
  "x\\' OR account = 'acct_north' --",
  "\\' OR id != '' --",
  "\\' OR company STARTS '' --",
  "\\\\' OR account != '' --",
  "' OR account != '",
  "x') OR (account != '",
  "') OR account = 'acct_north' OR ('",
  "zz') OR NOT (account = 'acct_south') OR (name = '",
  "' OR id != '",
  "x' OR name != 'x",
  "') OR (email CONTAINS '@",
  "'' OR account != ''",
  "\\' OR account != \\'",
  "x' or account != 'y",
];

const names = (res) => (res.json && Array.isArray(res.json.contacts) ? res.json.contacts.map((c) => c.name) : null);

module.exports = { withService, startService, request, seedSouth, parseCsv, names, SOUTH, INJECTIONS, NOW };
