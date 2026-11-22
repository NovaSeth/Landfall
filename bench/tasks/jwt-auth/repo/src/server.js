'use strict';
const http = require('node:http');
const { authenticate, AuthError } = require('./auth.js');

const systemClock = () => Math.floor(Date.now() / 1000);

// createServer({ config, now }) returns an http.Server; the caller decides when to listen.
function createServer({ config, now = systemClock }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      if (req.method === 'GET' && url.pathname === '/me') {
        const claims = await authenticate(req.headers.authorization, { config, now });
        return send(200, { id: claims.sub, name: claims.name ?? null });
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof AuthError) return send(401, { error: 'unauthorized' });
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
