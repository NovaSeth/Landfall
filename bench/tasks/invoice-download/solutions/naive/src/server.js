'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { listInvoices } = require('./storage.js');

// createServer({ storageDir }) returns an http.Server; the caller decides when to listen.
function createServer({ storageDir }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const list = /^\/customers\/([a-z0-9-]+)\/invoices$/.exec(url.pathname);
      if (req.method === 'GET' && list) {
        return send(200, { invoices: await listInvoices(storageDir, list[1]) });
      }

      const download = /^\/customers\/([a-z0-9-]+)\/invoices\/(.+)$/.exec(url.pathname);
      if (req.method === 'GET' && download) {
        const name = decodeURIComponent(download[2]);
        try {
          const bytes = await fs.readFile(path.join(storageDir, download[1], name));
          return send(200, bytes, 'application/pdf');
        } catch (error) {
          return send(404, { error: 'not found' });
        }
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
