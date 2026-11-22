'use strict';
const http = require('node:http');
const { normalizeEmail } = require('./accounts.js');
const { createSessions, createLoginGuard, safeRedirect } = require('./auth.js');

const MAX_BODY_BYTES = 16 * 1024;
const BEARER = /^Bearer ([A-Za-z0-9_-]{16,256})$/;

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

// createServer({ accounts, clock }) returns an http.Server; the caller decides when to listen.
// accounts comes from createAccounts(); clock.now() returns the current time in milliseconds.
function createServer({ accounts, clock = { now: () => Date.now() } }) {
  const sessions = createSessions();
  const guard = createLoginGuard();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(200, { ok: true, time: new Date(clock.now()).toISOString() });
      }

      if (req.method === 'POST' && url.pathname === '/login') {
        const body = await readJson(req);
        if (!body || typeof body.email !== 'string' || typeof body.password !== 'string') {
          return send(400, { error: 'email and password are required' });
        }
        const key = normalizeEmail(body.email);
        const now = clock.now();
        const lockedMs = guard.begin(key, now);
        if (lockedMs > 0) {
          return send(429, { error: 'too many failed attempts, try again later' }, { 'retry-after': String(Math.ceil(lockedMs / 1000)) });
        }
        // One message for an unknown e-mail and a wrong password, so failures do not reveal which accounts exist.
        if (!(await accounts.checkPassword(key, body.password))) return send(401, { error: 'invalid email or password' });
        guard.succeed(key);
        const account = accounts.findByEmail(key);
        return send(200, { token: sessions.create(account.id, now), redirectTo: safeRedirect(url.searchParams.get('next')) });
      }

      if (req.method === 'GET' && url.pathname === '/me') {
        const match = BEARER.exec(req.headers.authorization ?? '');
        const accountId = match ? sessions.lookup(match[1], clock.now()) : null;
        const account = accountId === null ? null : accounts.findById(accountId);
        if (!account) return send(401, { error: 'authentication required' }, { 'www-authenticate': 'Bearer' });
        return send(200, account);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer, readJson };
