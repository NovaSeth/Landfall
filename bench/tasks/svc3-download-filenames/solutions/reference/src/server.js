'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { contentDisposition } = require('./disposition.js');

const MAX_JSON_BYTES = 16 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const PREVIEWABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'application/pdf']);
const silentLogger = { info() {}, warn() {}, error() {} };

class TooLarge extends Error {}

// Reads a request body up to `limit` bytes. Rejects with TooLarge above it.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => (size > limit ? reject(new TooLarge()) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

const validName = (name) => typeof name === 'string' && name.length >= 1 && name.length <= 255 && !/[\u0000-\u001f\u007f-\u009f]/.test(name);
const fileInfo = (f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, createdAt: new Date(f.createdAt).toISOString() });
const projectInfo = (p) => ({ id: p.id, name: p.name, createdAt: new Date(p.createdAt).toISOString() });

// One CSV field (RFC 4180): quoted when it holds a comma, a double quote, CR or LF. The report is opened in
// spreadsheets and names come from uploaders, so a text that starts like a formula (=, +, -, @, tab, CR, NUL) gets a
// leading single quote and is shown as text (ASVS 5.0 V1.2.10, OWASP CSV Injection).
function csvField(value) {
  const raw = String(value ?? '');
  const text = typeof value === 'string' && /^[=+\-@\t\r\u0000]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, logger.
function createServer({ store, apiKeys, clock = { now: () => Date.now() }, logger = silentLogger }) {
  let seq = 0;

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    // Sends a download: the content, its media type, and the name the browser saves it under.
    const download = (type, body, disposition, name) => {
      res.setHeader('content-disposition', contentDisposition(disposition, name));
      res.writeHead(200, {
        'content-type': type,
        'content-length': body.length,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      });
      res.end(body);
    };

    try {
      const path = new URL(req.url, 'http://files.internal').pathname;
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const match = /^Bearer (\S{1,200})$/.exec(req.headers.authorization ?? '');
      const user = match ? apiKeys.userFor(match[1]) : null;
      if (!user) return send(401, { error: 'unknown API key' });

      const ownProject = async (id) => {
        const project = await store.getProject(id);
        return project && project.owner === user ? project : null;
      };
      const ownFile = async (id) => {
        const file = await store.getFile(id);
        return file && (await ownProject(file.projectId)) ? file : null;
      };

      if (req.method === 'POST' && path === '/projects') {
        let body;
        try {
          body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString('utf8'));
        } catch (error) {
          if (error instanceof TooLarge) throw error;
          return send(400, { error: 'invalid JSON' });
        }
        if (!body || !validName(body.name)) return send(400, { error: 'invalid project name' });
        const project = await store.insertProject({ id: crypto.randomUUID(), owner: user, name: body.name, createdAt: clock.now() });
        return send(201, projectInfo(project));
      }

      const projectRoute = /^\/projects\/([^/]+)\/(files|export|report\.csv)$/.exec(path);
      if (projectRoute) {
        const project = await ownProject(projectRoute[1]);
        if (!project) return send(404, { error: 'no such project' });
        const what = projectRoute[2];

        if (req.method === 'POST' && what === 'files') {
          let name;
          try {
            name = decodeURIComponent(req.headers['x-filename'] ?? '');
          } catch {
            return send(400, { error: 'X-Filename is not valid percent-encoding' });
          }
          if (!validName(name)) return send(400, { error: 'invalid file name' });
          const content = await readBody(req, MAX_FILE_BYTES);
          const type = (req.headers['content-type'] ?? 'application/octet-stream').trim() || 'application/octet-stream';
          seq += 1;
          const file = await store.insertFile({ id: crypto.randomUUID(), projectId: project.id, name, type, size: content.length, content, createdAt: clock.now(), seq });
          return send(201, fileInfo(file));
        }
        if (req.method === 'GET' && what === 'files') {
          return send(200, { files: (await store.listFiles(project.id)).map(fileInfo) });
        }
        if (req.method === 'GET' && what === 'export') {
          const files = (await store.listFiles(project.id)).map(fileInfo);
          const body = Buffer.from(JSON.stringify({ project: projectInfo(project), files }, null, 2));
          return download('application/json', body, 'attachment', `${project.name}.json`);
        }
        if (req.method === 'GET' && what === 'report.csv') {
          const files = (await store.listFiles(project.id)).map(fileInfo);
          const lines = ['name,type,size,createdAt', ...files.map((f) => [f.name, f.type, f.size, f.createdAt].map(csvField).join(','))];
          return download('text/csv; charset=utf-8', Buffer.from(`${lines.join('\r\n')}\r\n`), 'attachment', `${project.name} files.csv`);
        }
      }

      const fileRoute = /^\/files\/([^/]+)\/(download|preview)$/.exec(path);
      if (req.method === 'GET' && fileRoute) {
        const file = await ownFile(fileRoute[1]);
        if (!file) return send(404, { error: 'no such file' });
        const content = Buffer.from(file.content);
        if (fileRoute[2] === 'download') return download(file.type, content, 'attachment', file.name);
        const type = file.type.split(';', 1)[0].trim().toLowerCase();
        if (!PREVIEWABLE.has(type)) return send(415, { error: 'this file type cannot be previewed' });
        return download(type, content, 'inline', file.name);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof TooLarge) {
        if (!res.headersSent) send(413, { error: 'too large' });
        return;
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, csvField };
