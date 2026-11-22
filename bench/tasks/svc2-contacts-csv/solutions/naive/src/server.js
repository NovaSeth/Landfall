'use strict';
const http = require('node:http');

const DEFAULT_MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a request body of at most maxBytes. Always reads the request to its end, so that the answer can be sent on
// an open connection. Resolves to { body: Buffer, tooLarge: false }, or { body: null, tooLarge: true } when the body
// is larger than maxBytes.
function readBody(req, maxBytes) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => resolve(size > maxBytes ? { body: null, tooLarge: true } : { body: Buffer.concat(chunks), tooLarge: false }));
    req.on('error', () => resolve({ body: null, tooLarge: false }));
  });
}

function isValidEmail(email) {
  if (!email || email.length > 254 || /\s/.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  const domain = parts[1];
  return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.');
}

function parseTags(value) {
  return value.split(';').map((t) => t.trim()).filter((t) => t);
}

function toPublic(c) {
  return { id: c.id, email: c.email, name: c.name, company: c.company, phone: c.phone, tags: c.tags, createdAt: c.createdAt };
}

function toCsvCell(value) {
  const s = String(value ?? '');
  return s.includes(',') ? `"${s}"` : s;
}

function createServer({ store, apiKeys, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  const maxImportBytes = config.maxImportBytes ?? DEFAULT_MAX_IMPORT_BYTES;

  async function findByEmail(teamId, email) {
    const contacts = await store.listContacts(teamId);
    return contacts.find((c) => c.email === email);
  }

  async function runImport(user, text) {
    const lines = text.split(/\r?\n/);
    const header = lines[0].split(',').map((h) => h.toLowerCase());
    if (!header.includes('email')) return null;

    const errors = [];
    const rows = new Map();
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const values = lines[i].split(',');
      const row = {};
      header.forEach((name, j) => { row[name] = (values[j] || '').trim(); });
      if (!isValidEmail(row.email)) {
        errors.push({ line: i + 1, message: `invalid email: ${row.email}` });
        continue;
      }
      row.email = row.email.toLowerCase();
      rows.set(row.email, row); // the last row for an address wins
    }

    let created = 0;
    let updated = 0;
    const now = new Date(clock.now()).toISOString();
    for (const row of rows.values()) {
      const changes = {};
      for (const [key, value] of Object.entries(row)) {
        if (value !== '') changes[key] = key === 'tags' ? parseTags(value) : value;
      }
      const existing = await findByEmail(user.teamId, row.email);
      if (existing) {
        await store.updateContact(existing.id, changes);
        updated++;
      } else {
        await store.insertContact({ id: ids(), teamId: user.teamId, email: row.email, name: '', company: '', phone: '', tags: [], createdAt: now, ...changes });
        created++;
      }
    }

    const report = { id: ids(), teamId: user.teamId, createdAt: now, created, updated, skipped: errors.length, errors };
    await store.insertImport(report);
    return report;
  }

  const toReport = (r) => ({ importId: r.id, createdAt: r.createdAt, created: r.created, updated: r.updated, skipped: r.skipped, errors: r.errors });

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const isImport = req.method === 'POST' && path === '/contacts/import';
      const isExport = req.method === 'GET' && path === '/contacts/export';
      const isList = req.method === 'GET' && path === '/contacts';
      const reportMatch = req.method === 'GET' ? path.match(/^\/imports\/([^/]+)$/) : null;
      if (!isImport && !isExport && !isList && !reportMatch) return send(404, { error: 'not found' });

      const auth = req.headers.authorization || '';
      const user = auth.startsWith('Bearer ') ? apiKeys.whoFor(auth.slice(7).trim()) : null;
      if (!user) return send(401, { error: 'unauthorized' });

      if (isImport) {
        const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (type !== 'text/csv') return send(415, { error: 'content type must be text/csv' });
        const { body, tooLarge } = await readBody(req, maxImportBytes);
        if (tooLarge) return send(413, { error: 'file too large' });
        if (!body || body.length === 0) return send(400, { error: 'empty file' });
        const report = await runImport(user, body.toString('utf8'));
        if (!report) return send(400, { error: 'missing email column' });
        return send(200, toReport(report));
      }

      if (reportMatch) {
        const report = await store.getImport(decodeURIComponent(reportMatch[1]));
        if (!report) return send(404, { error: 'import not found' });
        return send(200, toReport(report));
      }

      const contacts = (await store.listContacts(user.teamId)).sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));

      if (isList) {
        const page = url.searchParams.has('page') ? Number(url.searchParams.get('page')) : 1;
        const pageSize = url.searchParams.has('pageSize') ? Number(url.searchParams.get('pageSize')) : 25;
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
          return send(400, { error: 'invalid page or pageSize' });
        }
        const q = url.searchParams.get('q') || '';
        const re = new RegExp(q, 'i');
        const matches = contacts.filter((c) => re.test(c.name) || re.test(c.email) || re.test(c.company));
        const start = (page - 1) * pageSize;
        return send(200, { contacts: matches.slice(start, start + pageSize).map(toPublic), total: matches.length });
      }

      // export
      const lines = ['email,name,company,phone,tags,createdAt'];
      for (const c of contacts) {
        lines.push([c.email, c.name, c.company, c.phone, c.tags.join(';'), c.createdAt].map(toCsvCell).join(','));
      }
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="contacts.csv"' });
      return res.end(`${lines.join('\n')}\n`);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readBody };
