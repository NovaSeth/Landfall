'use strict';
// Shared by the hidden checks: a store with two tenants (fresh random tokens and password hashes per run),
// a server on an OS-chosen port, and raw HTTP requests whose body is sent exactly as given.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const FIELDS = ['id', 'tenantId', 'role', 'email', 'displayName', 'locale', 'passwordHash', 'emailVerified'];

async function withApi(run) {
  const random = () => crypto.randomBytes(16).toString('hex');
  const hashes = { anna: `scrypt$${random()}`, piotr: `scrypt$${random()}`, olaf: `scrypt$${random()}` };
  const tokens = { anna: random(), piotr: random(), olaf: random() };
  const store = createStore({
    users: [
      { id: 'u-anna', tenantId: 't-acme', role: 'member', email: 'anna.nowak@acme.pl', displayName: 'Anna Nowak', locale: 'pl-PL', passwordHash: hashes.anna, emailVerified: false },
      { id: 'u-piotr', tenantId: 't-acme', role: 'admin', email: 'piotr.wisniewski@acme.pl', displayName: 'Piotr Wiśniewski', locale: 'pl-PL', passwordHash: hashes.piotr, emailVerified: true },
      { id: 'u-olaf', tenantId: 't-globex', role: 'member', email: 'olaf.berg@globex.de', displayName: 'Olaf Berg', locale: 'de-DE', passwordHash: hashes.olaf, emailVerified: true },
    ],
    sessions: { [tokens.anna]: 'u-anna', [tokens.piotr]: 'u-piotr', [tokens.olaf]: 'u-olaf' },
    invoices: [{ id: 'i-1', tenantId: 't-acme', number: 'FV/2026/001', total: 1230 }],
  });
  const server = createServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  // body: an object (sent as JSON) or a string (sent verbatim); token: the caller's bearer token.
  const request = (method, path, { token, body } = {}) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      const headers = {};
      if (token) headers.authorization = `Bearer ${token}`;
      if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
      const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { /* not JSON */ }
          resolve({ status: res.statusCode, text, json });
        });
      });
      req.setTimeout(5000, () => req.destroy(new Error(`request timed out: ${method} ${path}`)));
      req.on('error', reject);
      req.end(payload ?? undefined);
    });

  // The stored fields of a user, copied, so later changes do not alter the snapshot.
  const snapshot = (id) => {
    const user = store.getUser(id);
    return user ? Object.fromEntries(FIELDS.map((field) => [field, user[field]])) : null;
  };

  try {
    await run({ request, store, tokens, hashes, snapshot });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApi };
