'use strict';
const http = require('node:http');
const { requireTenant } = require('./auth.js');

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function csvField(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const amount = (grosze) => (grosze / 100).toFixed(2);

// createServer({ store, apiKeys }) returns an http.Server; the caller decides when to listen.
// store: see src/store.js. apiKeys: { [key]: tenantId }.
function createServer({ store, apiKeys }) {
  const tenant = requireTenant(apiKeys);

  const routes = {
    'GET /health': (req, res) => sendJson(res, 200, { ok: true }),
    'GET /invoices': tenant((req, res) => sendJson(res, 200, { invoices: store.findInvoices({ tenantId: req.tenantId }) })),
    'GET /invoices/export.csv': (req, res) => {
      const invoices = store.findInvoices({ tenantId: req.tenantId });
      const lines = ['number,customer,issueDate,net,vat,gross'];
      for (const i of invoices) {
        lines.push([i.number, i.customer, i.issueDate, amount(i.net), amount(i.vat), amount(i.gross)].map(csvField).join(','));
      }
      res.writeHead(200, { 'content-type': 'text/csv' });
      res.end(lines.join('\n') + '\n');
    },
  };

  return http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const route = routes[`${req.method} ${pathname}`];
    try {
      if (!route) return sendJson(res, 404, { error: 'not found' });
      await route(req, res);
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
