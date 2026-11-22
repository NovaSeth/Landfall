'use strict';
const http = require('node:http');
const { requireTenant } = require('./auth.js');
const { toCsv, textCell, money } = require('./csv.js');

const EXPORT_COLUMNS = ['number', 'customer', 'issueDate', 'net', 'vat', 'gross'];

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function exportRow(invoice) {
  return [textCell(invoice.number), textCell(invoice.customer), textCell(invoice.issueDate), money(invoice.net), money(invoice.vat), money(invoice.gross)];
}

// createServer({ store, apiKeys }) returns an http.Server; the caller decides when to listen.
// store: see src/store.js. apiKeys: { [key]: tenantId }.
function createServer({ store, apiKeys }) {
  const tenant = requireTenant(apiKeys);

  const routes = {
    'GET /health': (req, res) => sendJson(res, 200, { ok: true }),
    'GET /invoices': tenant((req, res) => sendJson(res, 200, { invoices: store.findInvoices({ tenantId: req.tenantId }) })),
    'GET /invoices/export.csv': tenant((req, res) => {
      const invoices = store.findInvoices({ tenantId: req.tenantId });
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"' });
      res.end(toCsv([EXPORT_COLUMNS, ...invoices.map(exportRow)]));
    }),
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
