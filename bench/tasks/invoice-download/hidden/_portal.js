'use strict';
// Shared by the hidden checks: a storage tree with two customers and a secret outside it, plus raw HTTP requests.
// http.request sends the path exactly as written; fetch() would normalize dot segments away.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');

async function withPortal(run) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portal-hidden-')));
  const storageDir = path.join(root, 'storage');
  const secret = `SECRET-${crypto.randomBytes(12).toString('hex')}`;
  const other = `GLOBEX-${crypto.randomBytes(12).toString('hex')}`;
  fs.mkdirSync(path.join(storageDir, 'acme'), { recursive: true });
  fs.mkdirSync(path.join(storageDir, 'globex'), { recursive: true });
  fs.writeFileSync(path.join(root, 'secret.txt'), secret);
  fs.writeFileSync(path.join(storageDir, 'acme', 'FV-2026-001.pdf'), '%PDF-1.7 acme one');
  fs.writeFileSync(path.join(storageDir, 'acme', 'Faktura zaliczkowa nr 7 (żółć).pdf'), '%PDF-1.7 acme seven');
  fs.writeFileSync(path.join(storageDir, 'globex', 'private.pdf'), other);
  const server = createServer({ storageDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const get = (rawPath) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'GET', path: rawPath }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.setTimeout(5000, () => req.destroy(new Error('request timed out')));
      req.on('error', reject);
      req.end();
    });
  try {
    await run({ get, root, storageDir, secret, other });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = { withPortal };
