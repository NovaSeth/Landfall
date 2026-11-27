'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { createLinks } = require('./links.js');

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const DAY = 86400;
const silentLogger = { info() {}, warn() {}, error() {} };
const CONTENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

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

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const validSlug = (value) => typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(value);
// eslint-disable-next-line no-control-regex
const validName = (value) => typeof value === 'string' && value.length >= 1 && value.length <= 100 && !/[/\\\u0000-\u001f\u007f]/.test(value) && value !== '.' && value !== '..';
const validTitle = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, photographers, clock, logger, config.
function createServer({ store, photographers, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';
  const links = createLinks({ secret: config.linkSecret, baseUrl, clock, logger });
  const nowSeconds = () => Math.floor(clock.now() / 1000);

  async function photoOf(slug, name) {
    const [photo] = await store.find('photos', (p) => p.gallery === slug && p.name === name);
    return photo ?? null;
  }

  // Names and titles are text, and links go into attributes: both are escaped for HTML.
  function galleryPage(gallery, photos, expires) {
    const items = photos.map((photo) => {
      const view = escapeHtml(links.sign(['p', gallery.id, photo.name], expires));
      const original = escapeHtml(links.sign(['o', gallery.id, photo.name], expires));
      const favourite = escapeHtml(links.sign(['f', gallery.id, photo.name], expires));
      const name = escapeHtml(photo.name);
      return `<li><img src="${view}" alt="${name}"><p>${name}</p><a href="${original}">Download original</a>`
        + `<form method="post" action="${favourite}"><button>Favourite</button></form></li>`;
    });
    const title = escapeHtml(gallery.title);
    return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>`
      + `<body><h1>${title}</h1><ul>${items.join('')}</ul></body></html>`;
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      if (status === 204) {
        res.writeHead(204, { 'cache-control': 'no-store', ...headers });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    const fail = (status, message) => send(status, { error: message });

    try {
      const path = req.url.split('?', 1)[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      // ---- Client routes, opened through signed links. ----
      const client = /^\/(g)\/([^/]+)$|^\/([pof])\/([^/]+)\/([^/]+)$/.exec(path);
      if (client) {
        const kind = client[1] ?? client[3];
        const wanted = { g: 'GET', p: 'GET', o: 'GET', f: 'POST' }[kind];
        if (req.method !== wanted) return fail(405, 'method not allowed');
        const link = links.verify(req);
        if (!link) return fail(403, 'link invalid or expired');
        // The decoded parts are the ones the signature covers.
        const [, slug, name] = link.parts;
        const gallery = await store.get('galleries', slug);
        if (!gallery) return fail(404, 'no such gallery');

        if (kind === 'g') {
          const photos = await store.find('photos', (p) => p.gallery === slug);
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
          return res.end(galleryPage(gallery, photos, link.expires));
        }

        const photo = await photoOf(slug, name);
        if (!photo) return fail(404, 'no such photo');

        if (kind === 'f') {
          await store.addToSet('galleries', slug, 'favourites', name); // one step: quick clicks are not lost
          return send(204);
        }

        const bytes = Buffer.from(photo.data, 'base64');
        const headers = {
          'content-type': photo.contentType,
          'content-length': bytes.length,
          // Not for shared caches: they would keep serving the photo after the link has expired.
          'cache-control': 'private, no-store',
        };
        if (kind === 'o') headers['content-disposition'] = 'attachment';
        res.writeHead(200, headers);
        return res.end(bytes);
      }

      // ---- Photographer routes. ----
      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const photographer = auth ? photographers.userFor(auth[1]) : null;

      if (path === '/galleries' && req.method === 'POST') {
        if (!photographer) return fail(401, 'API key required');
        const body = await readJson(req);
        if (!isObject(body) || !validSlug(body.slug) || !validTitle(body.title)) return fail(400, 'slug and title are required');
        const gallery = { id: body.slug, owner: photographer, title: body.title.trim(), favourites: [], createdAt: new Date(clock.now()).toISOString() };
        if (!(await store.insert('galleries', gallery))) return fail(409, 'slug already in use');
        return send(201, { slug: gallery.id, title: gallery.title });
      }

      const own = /^\/galleries\/([^/]+)\/(photos|links|favourites)$/.exec(path);
      if (!own) return fail(404, 'not found');
      if (!photographer) return fail(401, 'API key required');
      const slug = safeDecode(own[1]);
      const gallery = slug === null ? null : await store.get('galleries', slug);
      if (!gallery) return fail(404, 'no such gallery');
      if (gallery.owner !== photographer) return fail(403, 'not your gallery');

      if (own[2] === 'photos' && req.method === 'POST') {
        const body = await readJson(req);
        if (!isObject(body) || !validName(body.name)) return fail(400, 'name is invalid');
        if (!CONTENT_TYPES.has(body.contentType)) return fail(400, 'contentType must be image/jpeg, image/png or image/webp');
        if (typeof body.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) return fail(400, 'data must be base64');
        if (await photoOf(slug, body.name)) return fail(409, 'a photo with this name exists');
        await store.insert('photos', { id: crypto.randomUUID(), gallery: slug, name: body.name, contentType: body.contentType, data: body.data });
        return send(201, { name: body.name });
      }

      if (own[2] === 'links' && req.method === 'POST') {
        const body = await readJson(req);
        if (!isObject(body) || !Number.isInteger(body.days) || body.days < 1 || body.days > 30) return fail(400, 'days must be a whole number from 1 to 30');
        const expires = nowSeconds() + body.days * DAY;
        return send(201, { url: links.sign(['g', slug], expires), expires: new Date(expires * 1000).toISOString() });
      }

      if (own[2] === 'favourites' && req.method === 'GET') return send(200, { favourites: gallery.favourites });

      return fail(404, 'not found');
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return fail(500, 'internal error');
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
