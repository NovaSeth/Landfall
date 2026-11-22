'use strict';
const http = require('node:http');

const MAX_FILE_BYTES = 5 * 1024 * 1024; // one file
const QUOTA_BYTES = 20 * 1024 * 1024; // all files of one user

// createServer({ storageDir, store, clock, users }) returns an http.Server; the caller decides when to listen.
//   storageDir - existing directory for the uploaded bytes
//   store      - metadata database (createMemoryStore() from ./store.js or the same async API)
//   clock      - clock.now() returns milliseconds since the epoch; take time only from it
//   users      - createUsers() from ./users.js; users.authenticate(apiKey) -> { id, name } or null
// The routes are described in docs/spec.md.
function createServer({ storageDir, store, clock = { now: () => Date.now() }, users }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const sendJson = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(200, { ok: true });

      return sendJson(404, { error: 'not found' });
    } catch (error) {
      return sendJson(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer, MAX_FILE_BYTES, QUOTA_BYTES };
