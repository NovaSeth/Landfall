'use strict';
const http = require('node:http');
const { handlePaymentWebhook, HttpError } = require('./webhooks.js');

// createServer({ store, config }) returns an http.Server; the caller decides when to listen.
function createServer({ store, config }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const one = /^\/invoices\/([A-Za-z0-9-]+)$/.exec(url.pathname);
      if (req.method === 'GET' && one) {
        const invoice = await store.getInvoice(one[1]);
        return invoice ? send(200, invoice) : send(404, { error: 'not found' });
      }

      if (req.method === 'POST' && url.pathname === '/webhooks/payments') {
        const [status, body] = await handlePaymentWebhook(req, { store, config });
        return send(status, body);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
