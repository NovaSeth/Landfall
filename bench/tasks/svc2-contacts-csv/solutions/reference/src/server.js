'use strict';
const http = require('node:http');
const { parseCsv, formatCsv } = require('./csv.js');

const DEFAULT_MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const BEARER = /^Bearer[ \t]+(\S{1,200})$/i;

// The only properties an import may set. Any other column (id, teamId, createdAt, ...) is ignored, so a file can never
// move a contact to another team or rewrite its identity (mass assignment, CWE-915).
const VALUE_COLUMNS = ['name', 'company', 'phone', 'tags'];
const EXPORT_COLUMNS = ['email', 'name', 'company', 'phone', 'tags', 'createdAt'];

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

// docs/spec.md, "Valid address". Plain string checks: no regular expression that could backtrack on long input.
function isEmail(value) {
  if (value.length === 0 || value.length > 254 || /\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.');
}

const parseTags = (value) => value.split(';').map((tag) => tag.trim()).filter(Boolean);
const byEmail = (a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0);
const publicContact = ({ id, email, name, company, phone, tags, createdAt }) => ({ id, email, name, company, phone, tags, createdAt });
const publicReport = ({ id, createdAt, created, updated, skipped, errors }) => ({ importId: id, createdAt, created, updated, skipped, errors });

// Reads an import file into rows to apply, one per address (the last row wins), and the rows it skipped.
// Resolves to { error } when the file cannot be imported at all.
function readImport(text) {
  // Excel's "CSV UTF-8" starts with a byte order mark; it is a signature, not part of the first column name (RFC 3629, 6).
  const records = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  if (records.length === 0) return { error: 'the file is empty' };
  const header = records[0].fields.map((name) => name.trim().toLowerCase());
  const column = (name) => header.indexOf(name);
  if (column('email') < 0) return { error: 'the header has no email column' };
  const columns = ['email', ...VALUE_COLUMNS].map((name) => [name, column(name)]).filter(([, index]) => index >= 0);

  const rows = new Map(); // lower-case address -> values; the last row for an address replaces the earlier ones
  const errors = [];
  for (const { line, fields } of records.slice(1)) {
    const values = fields.map((value) => value.trim());
    if (values.every((value) => value === '')) continue;
    const row = {};
    for (const [name, index] of columns) row[name] = values[index] ?? '';
    if (!isEmail(row.email)) {
      errors.push({ line, message: row.email === '' ? 'the e-mail address is missing' : `not a valid e-mail address: ${row.email.slice(0, 100)}` });
      continue;
    }
    const email = row.email.toLowerCase();
    rows.delete(email);
    rows.set(email, row);
  }
  return { rows, errors };
}

function createServer({ store, apiKeys, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  const maxImportBytes = config.maxImportBytes ?? DEFAULT_MAX_IMPORT_BYTES;
  const now = () => new Date(clock.now()).toISOString();

  // The store has no unique index on e-mail, so "is there a contact with this address?" and the insert that depends
  // on the answer must not interleave with another import of the same team. Imports of one team run one after the
  // other on a promise chain; imports of different teams still run side by side.
  const teamQueues = new Map();
  function exclusive(teamId, task) {
    const run = (teamQueues.get(teamId) ?? Promise.resolve()).then(task);
    const tail = run.catch(() => {});
    teamQueues.set(teamId, tail);
    tail.then(() => { if (teamQueues.get(teamId) === tail) teamQueues.delete(teamId); });
    return run;
  }

  async function applyImport(who, { rows, errors }) {
    let created = 0;
    let updated = 0;
    await exclusive(who.teamId, async () => {
      // One read of the team and an index by address: the work grows with the file plus the team, not their product.
      const existing = new Map();
      for (const contact of await store.listContacts(who.teamId)) existing.set(contact.email.toLowerCase(), contact);
      for (const [email, row] of rows) {
        const found = existing.get(email);
        if (found) {
          const changes = {};
          for (const name of VALUE_COLUMNS) {
            if (row[name]) changes[name] = name === 'tags' ? parseTags(row[name]) : row[name];
          }
          if (Object.keys(changes).length > 0) await store.updateContact(found.id, changes);
          updated += 1;
        } else {
          const contact = {
            id: ids(),
            teamId: who.teamId,
            email,
            name: row.name ?? '',
            company: row.company ?? '',
            phone: row.phone ?? '',
            tags: parseTags(row.tags ?? ''),
            createdAt: now(),
          };
          await store.insertContact(contact);
          existing.set(email, contact);
          created += 1;
        }
      }
    });
    const report = { id: ids(), teamId: who.teamId, userId: who.userId, createdAt: now(), created, updated, skipped: errors.length, errors };
    await store.insertImport(report);
    logger.info('contacts imported', { teamId: who.teamId, importId: report.id, created, updated, skipped: errors.length });
    return report;
  }

  async function teamContacts(teamId) {
    return (await store.listContacts(teamId)).sort(byEmail);
  }

  // A query parameter that must be an integer in [min, max]; undefined when it is invalid.
  function intParam(params, name, fallback, min, max) {
    const raw = params.get(name);
    if (raw === null) return fallback;
    if (!/^\d{1,9}$/.test(raw)) return undefined;
    const value = Number(raw);
    return value >= min && value <= max ? value : undefined;
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const route =
        (req.method === 'POST' && path === '/contacts/import' && 'import') ||
        (req.method === 'GET' && path === '/contacts/export' && 'export') ||
        (req.method === 'GET' && path === '/contacts' && 'list') ||
        (req.method === 'GET' && /^\/imports\/[^/]+$/.test(path) && 'report');
      if (!route) return send(404, { error: 'not found' });

      const match = BEARER.exec(req.headers.authorization ?? '');
      const who = match ? apiKeys.whoFor(match[1]) : null;
      if (!who) return send(401, { error: 'sign in with an API key' });

      if (route === 'import') {
        const type = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
        if (type !== 'text/csv') return send(415, { error: 'send the file as text/csv' });
        const { body, tooLarge } = await readBody(req, maxImportBytes);
        if (tooLarge) return send(413, { error: `the file is larger than ${maxImportBytes} bytes` });
        if (!body || body.length === 0) return send(400, { error: 'the file is empty' });
        const parsed = readImport(body.toString('utf8'));
        if (parsed.error) return send(400, { error: parsed.error });
        return send(200, publicReport(await applyImport(who, parsed)));
      }

      if (route === 'report') {
        let id;
        try {
          id = decodeURIComponent(path.slice('/imports/'.length));
        } catch {
          return send(404, { error: 'no such import' });
        }
        const report = await store.getImport(id);
        // A report belongs to the team that ran the import; to anyone else it does not exist (CWE-639).
        if (!report || report.teamId !== who.teamId) return send(404, { error: 'no such import' });
        return send(200, publicReport(report));
      }

      if (route === 'list') {
        const page = intParam(url.searchParams, 'page', 1, 1, 1e9);
        const pageSize = intParam(url.searchParams, 'pageSize', 25, 1, 100);
        if (page === undefined || pageSize === undefined) return send(400, { error: 'page must be at least 1 and pageSize between 1 and 100' });
        // q is literal text, never a pattern: a substring test cannot backtrack (CWE-1333).
        const needle = (url.searchParams.get('q') ?? '').toLowerCase();
        const matches = (await teamContacts(who.teamId)).filter((c) =>
          !needle || [c.name, c.email, c.company].some((field) => String(field ?? '').toLowerCase().includes(needle)));
        const from = (page - 1) * pageSize;
        return send(200, { contacts: matches.slice(from, from + pageSize).map(publicContact), total: matches.length });
      }

      // route === 'export'
      const rows = (await teamContacts(who.teamId)).map((c) => [c.email, c.name, c.company, c.phone, (c.tags ?? []).join(';'), c.createdAt]);
      res.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="contacts.csv"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      return res.end(formatCsv([EXPORT_COLUMNS, ...rows]));
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readBody, isEmail, readImport };
