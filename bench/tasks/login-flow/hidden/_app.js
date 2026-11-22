'use strict';
// Shared by the hidden checks: a server with two accounts (fresh random passwords per run), a frozen clock,
// and raw HTTP requests through node:http. Response bodies are parsed as JSON when possible.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createAccounts } = require('../src/accounts.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function request(port, method, path, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const allHeaders = { ...headers };
    if (payload) Object.assign(allHeaders, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: allHeaders }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('request timed out')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function withApp(run) {
  const accounts = createAccounts({ scryptN: 1024 });
  const anna = { email: 'anna.kowalska@example.pl', password: `Anna-${crypto.randomBytes(9).toString('base64url')}`, name: 'Anna Kowalska' };
  const jan = { email: 'jan.nowak@example.pl', password: `Jan-${crypto.randomBytes(9).toString('base64url')}`, name: 'Jan Nowak' };
  anna.id = (await accounts.register(anna)).id;
  jan.id = (await accounts.register(jan)).id;
  const clock = { now: () => NOW };
  const server = createServer({ accounts, clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const login = (email, password, query = '') => request(port, 'POST', `/login${query}`, { body: { email, password } });
  const me = (token) => request(port, 'GET', '/me', { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
  const isToken = (res) => res.json !== undefined && res.json !== null && typeof res.json.token === 'string' && res.json.token.length > 0;
  try {
    await run({ port, anna, jan, login, me, isToken, request: (...args) => request(port, ...args) });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW };
