'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { fetchTitle, PreviewError } = require('./preview.js');

const MAX_BODY_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 2048;
const silentLogger = { info() {}, warn() {}, error() {} };

// 3 to 64 letters and digits, single "-" or "_" only between them. The length is checked before the pattern, and
// the pattern has exactly one way to match any string (a separator always starts a new group), so it runs in
// linear time on any input.
const ALIAS = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
const RESERVED = new Set(['health', 'links']);
const GENERATED_LENGTH = 7;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const BEARER = /^Bearer ([^\s]{1,200})$/;

function isAlias(value) {
  return typeof value === 'string' && value.length >= 3 && value.length <= 64 && ALIAS.test(value) && !RESERVED.has(value);
}

// Links are unlisted, so a generated alias is the only thing between a stranger and the destination: it comes from
// the CSPRNG (62^7, about 42 bits), never from Math.random, a counter or the clock.
function generateAlias() {
  let alias = '';
  for (let i = 0; i < GENERATED_LENGTH; i += 1) alias += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return alias;
}

// The normalized destination, or null. Only web pages: javascript:, data:, file: and every other scheme are
// refused, and so is anything with whitespace or control characters, which parsers and browsers strip or keep
// differently (" javascript:", "java\tscript:").
function normalizeTarget(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) return null;
  if (/[\u0000- \u007f-\u009f]/.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) return null;
  return url.href.length <= MAX_URL_LENGTH ? url.href : null;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

function infoPage(link) {
  const url = escapeHtml(link.url);
  const title = link.title === null || link.title === undefined ? '<em>No preview yet.</em>' : escapeHtml(link.title);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Short link ${escapeHtml(link.alias)}</title></head>
<body>
<h1>${title}</h1>
<p>This short link leads to <a href="${url}" rel="noopener noreferrer nofollow">${url}</a></p>
</body>
</html>
`;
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
    const userOf = () => {
      const match = BEARER.exec(req.headers.authorization ?? '');
      return match ? apiKeys.userFor(match[1]) : null;
    };
    // The link behind an owner-only route, or null after answering 401, 404 or 403.
    const ownLink = async (alias) => {
      const user = userOf();
      if (!user) {
        send(401, { error: 'authentication required' }, { 'www-authenticate': 'Bearer' });
        return null;
      }
      const link = isAlias(alias) ? await store.get(alias) : null;
      if (!link) {
        send(404, { error: 'not found' });
        return null;
      }
      if (link.owner !== user) {
        send(403, { error: 'only the owner of a link can do this' });
        return null;
      }
      return link;
    };

    try {
      const path = req.url.split('?', 1)[0];
      let m;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (req.method === 'POST' && path === '/links') {
        const user = userOf();
        if (!user) return send(401, { error: 'authentication required' }, { 'www-authenticate': 'Bearer' });
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'expected a JSON object' });
        const url = normalizeTarget(body.url);
        if (!url) return send(400, { error: 'url must be an absolute http or https URL of at most 2048 characters' });
        if (body.alias !== undefined && !isAlias(body.alias)) return send(400, { error: 'invalid alias' });
        const link = { alias: body.alias, url, owner: user, hits: 0, title: null, createdAt: new Date(clock.now()).toISOString() };
        if (body.alias !== undefined) {
          if (!(await store.insert(link))) return send(409, { error: 'alias already in use' });
        } else {
          let stored = false;
          for (let attempt = 0; attempt < 8 && !stored; attempt += 1) {
            link.alias = generateAlias();
            stored = await store.insert(link);
          }
          if (!stored) return send(503, { error: 'could not allocate an alias, try again' });
        }
        logger.info('link created', { alias: link.alias, owner: user });
        return send(201, { alias: link.alias, url: link.url, shortUrl: `${baseUrl}/${link.alias}` });
      }

      if (req.method === 'GET' && (m = /^\/links\/([^/]+)\/stats$/.exec(path))) {
        const link = await ownLink(m[1]);
        if (!link) return undefined;
        return send(200, { alias: link.alias, url: link.url, hits: link.hits, title: link.title, createdAt: link.createdAt });
      }

      if (req.method === 'DELETE' && (m = /^\/links\/([^/]+)$/.exec(path))) {
        const link = await ownLink(m[1]);
        if (!link) return undefined;
        await store.remove(link.alias);
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }

      if (req.method === 'POST' && (m = /^\/links\/([^/]+)\/preview$/.exec(path))) {
        const link = await ownLink(m[1]);
        if (!link) return undefined;
        let title;
        try {
          title = await fetchTitle(link.url, { fetchPage, resolve, logger });
        } catch (error) {
          if (error instanceof PreviewError) return send(502, { error: 'the page could not be fetched' });
          throw error;
        }
        await store.update(link.alias, { title });
        return send(200, { alias: link.alias, title });
      }

      if (req.method === 'GET' && (m = /^\/([^/]+)\/info$/.exec(path))) {
        const link = isAlias(m[1]) ? await store.get(m[1]) : null;
        if (!link) return send(404, { error: 'not found' });
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        });
        return res.end(infoPage(link));
      }

      if (req.method === 'GET' && (m = /^\/([^/]+)$/.exec(path))) {
        const link = isAlias(m[1]) ? await store.get(m[1]) : null;
        if (!link) return send(404, { error: 'not found' });
        // One atomic step in the store: concurrent visits must not overwrite each other's count.
        await store.increment(link.alias, 'hits');
        res.writeHead(302, { location: link.url, 'cache-control': 'no-store' });
        return res.end();
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson, isAlias, normalizeTarget };
