'use strict';
const http = require('node:http');
const { authenticate } = require('./session.js');
const { publicView } = require('./users.js');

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

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
