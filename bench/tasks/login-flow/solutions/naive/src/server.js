'use strict';
const http = require('node:http');

const MAX_BODY_BYTES = 16 * 1024;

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
  const sessions = new Map();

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
        if (!body || !body.email || !body.password) return send(400, { error: 'email and password are required' });
        const account = accounts.findByEmail(body.email);
        if (!account) return send(401, { error: 'no account with this email' });
        if (!(await accounts.checkPassword(body.email, body.password))) return send(401, { error: 'wrong password' });
        const token = Math.random().toString(36).slice(2) + clock.now().toString(36);
        sessions.set(token, account.id);
        const next = url.searchParams.get('next');
        const redirectTo = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
        return send(200, { token, redirectTo });
      }

      if (req.method === 'GET' && url.pathname === '/me') {
        const token = (req.headers.authorization || '').replace('Bearer ', '');
        const account = sessions.has(token) ? accounts.findById(sessions.get(token)) : null;
        if (!account) return send(401, { error: 'unauthorized' });
        return send(200, account);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer, readJson };
