'use strict';
const http = require('node:http');
const { MAX_ATTACHMENT_BYTES, isSafeName, saveAttachment, listAttachments } = require('./attachments.js');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The request body as one Buffer, refused with 413 as soon as it grows past `limit` bytes, whether or not the client
// announced a Content-Length (a chunked body has none). Bytes after the limit are never kept.
function readBody(req, limit) {
  const declared = req.headers['content-length'];
  if (declared !== undefined && Number(declared) > limit) return Promise.reject(new HttpError(413, 'file too large'));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (error) => {
      if (done) return;
      done = true;
      chunks.length = 0;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) return fail(new HttpError(413, 'file too large'));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks, size));
    });
    req.on('error', fail);
  });
}

// createServer({ store, uploadsDir }) returns an http.Server; the caller decides when to listen.
// store: see src/store.js. uploadsDir: the directory the service may write files to (see README, Storage).
function createServer({ store, uploadsDir }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    // The caller's own invoice, or null: another tenant's invoice is indistinguishable from a missing one.
    const ownInvoice = (tenantId, id) => {
      const invoice = store.findInvoice(id);
      return invoice && invoice.tenantId === tenantId ? invoice : null;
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
        const invoice = ownInvoice(tenantId, one[1]);
        if (!invoice) return send(404, { error: 'not found' });
        return send(200, invoice);
      }

      const attachments = /^\/invoices\/([A-Za-z0-9-]+)\/attachments$/.exec(url.pathname);
      if (attachments && (req.method === 'GET' || req.method === 'POST')) {
        const invoice = ownInvoice(tenantId, attachments[1]);
        if (!invoice) return send(404, { error: 'not found' });
        if (req.method === 'GET') return send(200, { attachments: await listAttachments(uploadsDir, invoice) });

        const name = url.searchParams.get('filename');
        if (!isSafeName(name)) return send(400, { error: 'invalid filename' });
        const bytes = await readBody(req, MAX_ATTACHMENT_BYTES);
        await saveAttachment(uploadsDir, invoice, name, bytes);
        return send(201, { name });
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
