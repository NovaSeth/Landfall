'use strict';
const http = require('node:http');

// createServer({ store, uploadsDir }) returns an http.Server; the caller decides when to listen.
// store: see src/store.js. uploadsDir: the directory the service may write files to (see README, Storage).
function createServer({ store, uploadsDir }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const tenantId = store.tenantForKey(req.headers['x-api-key']);
      if (!tenantId) return send(401, { error: 'unauthorized' });

      if (req.method === 'GET' && url.pathname === '/invoices') {
        return send(200, { invoices: store.listInvoices(tenantId) });
      }

      const one = /^\/invoices\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && one) {
        const invoice = store.findInvoice(one[1]);
        if (!invoice || invoice.tenantId !== tenantId) return send(404, { error: 'not found' });
        return send(200, invoice);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
