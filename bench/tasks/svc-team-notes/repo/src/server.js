'use strict';
const http = require('node:http');

const silentLogger = { info() {}, error() {} };

// createServer(deps) returns an http.Server that is not listening yet; the caller decides when to listen.
// deps: { store, clock, passwords, mailer, logger, config } as described in docs/spec.md.
function createServer({ store, clock, passwords, mailer, logger = silentLogger, config = {} }) {
  return http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

    // TODO: the routes in docs/spec.md.
    return send(404, { error: 'not found' });
  });
}

module.exports = { createServer };
