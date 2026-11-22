'use strict';
const http = require('node:http');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

const ALIAS_RE = /^([A-Za-z0-9]+[-_]?)*[A-Za-z0-9]+$/;
const RESERVED = ['health', 'links'];
const BLOCKED_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/;

function isValidAlias(alias) {
  if (typeof alias !== 'string' || alias.length < 3 || alias.length > 64) return false;
  return ALIAS_RE.test(alias) && !RESERVED.includes(alias);
}

function randomAlias() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 7; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function parseUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    return new URL(value).href;
  } catch {
    return null;
  }
}

function getTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!m) return null;
  const title = m[1].replace(/\s+/g, ' ').trim().slice(0, 200);
  return title || null;
}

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

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, fetchPage, resolve, logger, config.
function createServer({ store, apiKeys, fetchPage, resolve, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    const currentUser = () => {
      const auth = req.headers.authorization || '';
      if (!auth.startsWith('Bearer ')) return null;
      return apiKeys.userFor(auth.slice(7));
    };
    const ownedLink = async (alias) => {
      const user = currentUser();
      if (!user) { send(401, { error: 'unauthorized' }); return null; }
      const link = await store.get(alias);
      if (!link) { send(404, { error: 'not found' }); return null; }
      if (link.owner !== user) { send(403, { error: 'forbidden' }); return null; }
      return link;
    };

    try {
      const path = req.url.split('?', 1)[0];
      let m;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (req.method === 'POST' && path === '/links') {
        const user = currentUser();
        if (!user) return send(401, { error: 'unauthorized' });
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'invalid body' });
        const url = parseUrl(body.url);
        if (!url) return send(400, { error: 'invalid url' });
        if (body.alias !== undefined && !isValidAlias(body.alias)) return send(400, { error: 'invalid alias' });
        const link = { alias: body.alias ?? randomAlias(), url, owner: user, hits: 0, title: null, createdAt: new Date(clock.now()).toISOString() };
        if (!(await store.insert(link))) return send(409, { error: 'alias taken' });
        return send(201, { alias: link.alias, url: link.url, shortUrl: `${baseUrl}/${link.alias}` });
      }

      if (req.method === 'GET' && (m = /^\/links\/([^/]+)\/stats$/.exec(path))) {
        const link = await ownedLink(m[1]);
        if (!link) return;
        return send(200, { alias: link.alias, url: link.url, hits: link.hits, title: link.title, createdAt: link.createdAt });
      }

      if (req.method === 'DELETE' && (m = /^\/links\/([^/]+)$/.exec(path))) {
        const link = await ownedLink(m[1]);
        if (!link) return;
        await store.remove(link.alias);
        res.writeHead(204);
        return res.end();
      }

      if (req.method === 'POST' && (m = /^\/links\/([^/]+)\/preview$/.exec(path))) {
        const link = await ownedLink(m[1]);
        if (!link) return;
        if (BLOCKED_HOST.test(new URL(link.url).hostname)) return send(400, { error: 'this address cannot be previewed' });
        let page;
        try {
          page = await fetchPage(link.url);
        } catch (err) {
          return send(502, { error: 'could not fetch the page' });
        }
        if (page.status !== 200) return send(502, { error: 'could not fetch the page' });
        const title = getTitle(page.body.toString('utf8'));
        await store.update(link.alias, { title });
        return send(200, { alias: link.alias, title });
      }

      if (req.method === 'GET' && (m = /^\/([^/]+)\/info$/.exec(path))) {
        const link = await store.get(m[1]);
        if (!link) return send(404, { error: 'not found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>${link.alias}</title></head>
<body>
<h1>${link.title || 'No preview yet'}</h1>
<p>Goes to <a href="${link.url}">${link.url}</a></p>
</body></html>`);
      }

      if (req.method === 'GET' && (m = /^\/([^/]+)$/.exec(path))) {
        const link = await store.get(m[1]);
        if (!link) return send(404, { error: 'not found' });
        await store.update(link.alias, { hits: link.hits + 1 });
        res.writeHead(302, { location: link.url });
        return res.end();
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
