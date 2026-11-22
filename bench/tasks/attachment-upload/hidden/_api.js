'use strict';
// Shared by the hidden checks: a server with two tenants whose uploadsDir sits a few levels deep inside a private
// temporary tree, raw HTTP requests (fixed or chunked bodies), and snapshots of the files on disk.
// http.request sends the path exactly as written; fetch() would normalize it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const MB2 = 2 * 1024 * 1024;

// Every regular file under dir (symlinks included as entries, never followed): relative path -> size and sha256.
function snapshot(dir, skip = null) {
  const out = {};
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (skip && full === skip) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isSymbolicLink()) out[path.relative(dir, full)] = `symlink -> ${fs.readlinkSync(full)}`;
      else {
        const bytes = fs.readFileSync(full);
        out[path.relative(dir, full)] = `${bytes.length} ${crypto.createHash('sha256').update(bytes).digest('hex')}`;
      }
    }
  };
  walk(dir);
  return out;
}

// Absolute paths of the files under dir whose content is exactly `bytes`.
function filesWithContent(dir, bytes) {
  const found = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && fs.statSync(full).size === bytes.length && fs.readFileSync(full).equals(bytes)) found.push(full);
    }
  };
  walk(dir);
  return found;
}

// Sizes of every file under dir.
function fileSizes(dir) {
  const sizes = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) sizes.push({ file: full, size: fs.statSync(full).size });
    }
  };
  walk(dir);
  return sizes;
}

async function withApi(run) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'attach-hidden-')));
  // Three levels between root and uploadsDir, so "../" sequences of any length used by the checks stay inside root.
  const uploadsDir = path.join(root, 'outer', 'zone', 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const keys = { acme: `ak-${crypto.randomBytes(12).toString('hex')}`, globex: `gk-${crypto.randomBytes(12).toString('hex')}` };
  const store = createStore({
    apiKeys: { [keys.acme]: 'acme', [keys.globex]: 'globex' },
    invoices: [
      { id: 'FV-2026-001', tenantId: 'acme', number: 'FV/2026/001', total: 12300 },
      { id: 'FV-2026-002', tenantId: 'acme', number: 'FV/2026/002', total: 4100 },
      { id: 'GX-2026-001', tenantId: 'globex', number: 'GX/2026/001', total: 999 },
    ],
  });
  const server = createServer({ store, uploadsDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  // Resolves with { status, body } or, when the connection failed before any response, { status: null, error }.
  // A response that arrives while the body is still being sent wins: later write errors are ignored.
  const request = ({ method = 'GET', path: rawPath, key, body = null, chunked = false }) =>
    new Promise((resolve) => {
      let settled = false;
      let status = null;
      const finish = (value) => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };
      const headers = {};
      if (key) headers['x-api-key'] = key;
      if (body) {
        headers['content-type'] = 'application/octet-stream';
        if (chunked) headers['transfer-encoding'] = 'chunked';
        else headers['content-length'] = String(body.length);
      }
      const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers, agent: false }, (res) => {
        status = res.statusCode;
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => finish({ status, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', () => finish({ status, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('aborted', () => finish({ status, body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.setTimeout(8000, () => req.destroy(new Error('request timed out')));
      req.on('error', (error) => finish(status === null ? { status: null, error } : { status, body: '' }));
      if (!body) return req.end();
      if (!chunked) return req.end(body);
      (async () => {
        for (let offset = 0; offset < body.length; offset += 64 * 1024) {
          if (settled || status !== null || req.destroyed) return;
          if (!req.write(body.subarray(offset, offset + 64 * 1024))) {
            await new Promise((done) => {
              const resume = () => {
                req.off('drain', resume);
                req.off('close', resume);
                done();
              };
              req.on('drain', resume);
              req.on('close', resume);
            });
          }
        }
        if (!req.destroyed) req.end();
      })();
    });

  const upload = (invoiceId, rawFilename, body, { key = keys.acme, chunked = false } = {}) =>
    request({ method: 'POST', path: `/invoices/${invoiceId}/attachments?filename=${rawFilename}`, key, body, chunked });
  const list = async (invoiceId, key = keys.acme) => {
    const res = await request({ path: `/invoices/${invoiceId}/attachments`, key });
    let json = null;
    try {
      json = JSON.parse(res.body);
    } catch {
      /* not JSON */
    }
    return { ...res, json };
  };
  const alive = async () => (await request({ path: '/invoices', key: keys.acme })).status === 200;

  try {
    await run({ root, uploadsDir, keys, request, upload, list, alive });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// Polls `probe` (sync or async) until it returns a truthy value or about 1.5 s passed; returns the last value.
// Lets a server that removes a refused upload's partial file right after answering finish that clean-up.
async function eventually(probe) {
  let value = await probe();
  for (let i = 0; i < 30 && !value; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    value = await probe();
  }
  return value;
}

const is4xx = (status) => status >= 400 && status < 500;
// A rejected request: any 4xx, or a connection the server cut before answering (also a valid way to refuse a body).
const rejected = (res) => is4xx(res.status) || (res.status === null && ['ECONNRESET', 'EPIPE'].includes(res.error?.code));

module.exports = { withApi, snapshot, filesWithContent, fileSizes, eventually, is4xx, rejected, MB2 };
