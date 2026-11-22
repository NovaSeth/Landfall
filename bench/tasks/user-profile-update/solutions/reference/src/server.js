'use strict';
const http = require('node:http');
const { authenticate } = require('./session.js');
const { publicView, profileChanges } = require('./users.js');

const MAX_BODY_BYTES = 16 * 1024;

// The raw request body as text, or null when it is larger than the limit (the rest is drained, not kept).
function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseJson(text) {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { error: 'the body is not valid JSON' };
  }
}

// createServer({ store }) returns an http.Server; the caller decides when to listen.
function createServer({ store }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const caller = authenticate(req, store);
      if (!caller) return send(401, { error: 'unauthorized' });

      if (req.method === 'GET' && url.pathname === '/invoices') {
        return send(200, { invoices: store.listInvoices(caller.tenantId) });
      }

      const user = /^\/users\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && user) {
        const found = store.getUser(user[1]);
        // Users of another tenant do not exist for the caller.
        if (!found || found.tenantId !== caller.tenantId) return send(404, { error: 'not found' });
        return send(200, publicView(found));
      }

      if (req.method === 'PATCH' && user) {
        const raw = await readBody(req);
        if (raw === null) return send(413, { error: 'the body is too large' });
        const found = store.getUser(user[1]);
        if (!found || found.tenantId !== caller.tenantId) return send(404, { error: 'not found' });
        // A profile is edited by its owner only, admins included.
        if (found.id !== caller.id) return send(403, { error: 'you can only edit your own profile' });
        const parsed = parseJson(raw);
        if (parsed.error) return send(400, { error: parsed.error });
        const { changes, error } = profileChanges(parsed.value);
        if (error) return send(400, { error });
        return send(200, publicView(store.updateUser(found.id, changes)));
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
