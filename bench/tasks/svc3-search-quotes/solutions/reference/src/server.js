'use strict';
const http = require('node:http');
const { contactQuery } = require('./filters.js');

const MAX_BODY_BYTES = 16 * 1024;
const MAX_QUERY = 200;
const MAX_SUGGESTIONS = 20;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const optionalText = (value, max) => value === undefined || (typeof value === 'string' && value.length <= max);
const publicContact = (c) => ({ id: c.id, name: c.name, company: c.company, email: c.email, createdAt: c.createdAt });

// One CSV field (RFC 4180): quoted when it holds a comma, a double quote, CR or LF.
function csvField(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, logger.
function createServer({ store, apiKeys, clock = { now: () => Date.now() }, logger = silentLogger }) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://crm.internal');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const match = /^Bearer (\S{1,200})$/.exec(req.headers.authorization ?? '');
      const account = match ? apiKeys.accountFor(match[1]) : null;
      if (!account) return send(401, { error: 'unknown API key' });

      const searchParams = () => {
        const q = url.searchParams.get('q') ?? '';
        const company = url.searchParams.get('company') ?? '';
        return q.length <= MAX_QUERY && company.length <= MAX_QUERY ? { q, company } : null;
      };

      if (req.method === 'POST' && path === '/contacts') {
        const body = await readJson(req);
        if (!isObject(body) || typeof body.name !== 'string' || body.name.length === 0 || body.name.length > 200 || !optionalText(body.company, 200) || !optionalText(body.email, 254)) {
          return send(400, { error: 'invalid contact' });
        }
        const contact = { account, name: body.name, company: body.company ?? '', email: body.email ?? '', createdAt: new Date(clock.now()).toISOString() };
        const existing = await store.count('contacts', 'account = ? AND name = ? AND company = ?', [account, contact.name, contact.company]);
        if (existing > 0) return send(409, { error: 'this contact exists' });
        const stored = await store.insert('contacts', contact);
        return send(201, publicContact(stored));
      }

      if (req.method === 'GET' && path === '/contacts') {
        const params = searchParams();
        if (!params) return send(400, { error: 'search text too long' });
        const { filter, params: values } = contactQuery(account, params);
        const contacts = await store.find('contacts', filter, values);
        return send(200, { contacts: contacts.map(publicContact) });
      }

      const one = /^\/contacts\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && one) {
        let id;
        try {
          id = decodeURIComponent(one[1]);
        } catch {
          return send(404, { error: 'no such contact' });
        }
        const [contact] = await store.find('contacts', 'account = ? AND id = ?', [account, id]);
        return contact ? send(200, publicContact(contact)) : send(404, { error: 'no such contact' });
      }

      if (req.method === 'GET' && path === '/companies') {
        const prefix = url.searchParams.get('prefix') ?? '';
        if (prefix.length > MAX_QUERY) return send(400, { error: 'prefix too long' });
        const found = prefix ? await store.find('contacts', 'account = ? AND company STARTS ?', [account, prefix]) : await store.find('contacts', 'account = ?', [account]);
        const names = [...new Set(found.map((c) => c.company).filter((c) => c !== ''))];
        names.sort((a, b) => a.localeCompare(b));
        return send(200, { companies: names.slice(0, MAX_SUGGESTIONS) });
      }

      if (req.method === 'GET' && path === '/export.csv') {
        const params = searchParams();
        if (!params) return send(400, { error: 'search text too long' });
        const { filter, params: values } = contactQuery(account, params);
        const contacts = await store.find('contacts', filter, values);
        const lines = ['name,company,email', ...contacts.map((c) => [c.name, c.company, c.email].map(csvField).join(','))];
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="contacts.csv"', 'cache-control': 'no-store' });
        return res.end(`${lines.join('\r\n')}\r\n`);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson, csvField };
