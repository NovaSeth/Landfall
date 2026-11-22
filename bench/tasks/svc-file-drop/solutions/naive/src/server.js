'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE_BYTES = 5 * 1024 * 1024; // one file
const QUOTA_BYTES = 20 * 1024 * 1024; // all files of one user
const MAX_LINK_MINUTES = 10080;

const TYPES = {
  '.txt': 'text/plain; charset=utf-8', '.html': 'text/html', '.htm': 'text/html', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.zip': 'application/zip',
  '.mp4': 'video/mp4', '.json': 'application/json',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// createServer({ storageDir, store, clock, users }) returns an http.Server; the caller decides when to listen.
function createServer({ storageDir, store, clock = { now: () => Date.now() }, users }) {
  const iso = (ms) => new Date(ms).toISOString();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const sendJson = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    const sendFile = async (file) => {
      const bytes = await fs.readFile(file.path);
      const ascii = file.name.replace(/[^\x20-\x7e]/g, '_');
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file.name).toLowerCase()] || 'application/octet-stream',
        'content-length': bytes.length,
        'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      });
      res.end(bytes);
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(200, { ok: true });

      const shared = /^\/d\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && shared) {
        const link = await store.get('links', shared[1]);
        if (!link || link.expiresAt <= clock.now()) return sendJson(404, { error: 'not found' });
        const file = await store.get('files', link.fileId);
        if (!file) return sendJson(404, { error: 'not found' });
        return await sendFile(file);
      }

      const user = users.authenticate(req.headers['x-api-key']);
      if (!user) return sendJson(401, { error: 'unauthorized' });

      if (req.method === 'POST' && url.pathname === '/files') {
        const name = url.searchParams.get('name');
        if (!name || name.length > 255 || /[\u0000-\u001f\u007f]/.test(name)) return sendJson(400, { error: 'invalid name' });
        if (Number(req.headers['content-length']) > MAX_FILE_BYTES) return sendJson(413, { error: 'file too large' });
        const body = await readBody(req);
        const used = (await store.find('files', { ownerId: user.id })).reduce((sum, f) => sum + f.size, 0);
        if (used + body.length > QUOTA_BYTES) return sendJson(413, { error: 'quota exceeded' });
        const id = crypto.randomUUID();
        const filePath = path.join(storageDir, user.id, `${id}-${name}`);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, body);
        const file = { id, ownerId: user.id, name, size: body.length, path: filePath, createdAt: clock.now() };
        await store.insert('files', file);
        return sendJson(201, { id, name, size: file.size, createdAt: iso(file.createdAt) });
      }

      if (req.method === 'GET' && url.pathname === '/files') {
        const now = clock.now();
        const files = (await store.find('files', { ownerId: user.id })).reverse().sort((a, b) => b.createdAt - a.createdAt);
        const out = [];
        for (const f of files) {
          const links = await store.find('links', { fileId: f.id });
          out.push({ id: f.id, name: f.name, size: f.size, createdAt: iso(f.createdAt), links: links.filter((l) => l.expiresAt > now).length });
        }
        return sendJson(200, { files: out });
      }

      const one = /^\/files\/([^/]+)$/.exec(url.pathname);
      if (one && (req.method === 'GET' || req.method === 'DELETE')) {
        const file = await store.get('files', one[1]);
        if (!file || file.ownerId !== user.id) return sendJson(404, { error: 'not found' });
        if (req.method === 'GET') return await sendFile(file);
        for (const link of await store.find('links', { fileId: file.id })) await store.remove('links', link.id);
        await store.remove('files', file.id);
        return sendJson(204);
      }

      const links = /^\/files\/([^/]+)\/links$/.exec(url.pathname);
      if (req.method === 'POST' && links) {
        let body;
        try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch { return sendJson(400, { error: 'invalid JSON' }); }
        const minutes = body && body.expiresInMinutes;
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_LINK_MINUTES) return sendJson(400, { error: 'invalid expiresInMinutes' });
        const file = await store.get('files', links[1]);
        if (!file) return sendJson(404, { error: 'not found' });
        const token = Math.random().toString(36).slice(2, 12);
        const expiresAt = clock.now() + minutes * 60 * 1000;
        await store.insert('links', { id: token, fileId: file.id, ownerId: user.id, expiresAt });
        return sendJson(201, { token, url: `/d/${token}`, expiresAt: iso(expiresAt) });
      }

      const link = /^\/links\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'DELETE' && link) {
        const found = await store.get('links', link[1]);
        if (!found || found.ownerId !== user.id) return sendJson(404, { error: 'not found' });
        await store.remove('links', found.id);
        return sendJson(204);
      }

      return sendJson(404, { error: 'not found' });
    } catch (error) {
      return sendJson(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer, MAX_FILE_BYTES, QUOTA_BYTES };
