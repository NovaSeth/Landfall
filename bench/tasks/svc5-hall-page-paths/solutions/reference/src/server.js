'use strict';
const http = require('node:http');
const { createRouter } = require('./router.js');
const { escapeHtml, layout } = require('./html.js');

const MAX_BODY_BYTES = 16 * 1024;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const silentLogger = { info() {}, warn() {}, error() {} };

// The protected areas of the site. Everything under a prefix needs the role given here.
const AREAS = [
  { prefix: '/admin', role: 'admin' },
  { prefix: '/members', role: 'member' },
];

// The one form of an address that the access rules and the router both see (docs/spec.md, Addresses): lower case,
// without a trailing slash. Nothing is decoded and no segment is resolved or dropped, so an address either names a
// page in exactly this form or names none; the guard can never judge a different path than the one that is routed.
function canonicalPath(path) {
  const lower = path.toLowerCase();
  return lower.length > 1 && lower.endsWith('/') ? lower.slice(0, -1) : lower;
}

function areaOf(path) {
  return AREAS.find((area) => path === area.prefix || path.startsWith(`${area.prefix}/`)) ?? null;
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

// Reads a JSON request body. Resolves to undefined when it is missing, too large or not valid JSON.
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

function isCalendarDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function validEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { slug, title, date } = body;
  const description = body.description ?? '';
  if (typeof slug !== 'string' || slug.length > 60 || !SLUG.test(slug)) return null;
  if (typeof title !== 'string' || title.length < 1 || title.length > 120) return null;
  if (!isCalendarDate(date)) return null;
  if (typeof description !== 'string' || description.length > 4000) return null;
  return { slug, title, date, description };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. See docs/spec.md.
function createServer({ store, sessions, logger = silentLogger, config = {} }) {
  const siteName = config.siteName ?? 'Upper Brook Village Hall';
  const router = createRouter();

  const html = (res, status, title, body) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(layout(siteName, title, body));
  };
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const eventLink = (e) => `<li><a href="/events/${encodeURIComponent(e.slug)}">${escapeHtml(e.title)}</a> (${escapeHtml(e.date)})</li>`;

  router.add('GET', '/health', ({ res }) => json(res, 200, { ok: true }));

  router.add('GET', '/', async ({ res }) => {
    const events = await store.listEvents();
    html(res, 200, 'Welcome', `<p>The village hall of Upper Brook, run by its members.</p>\n<ul>${events.map(eventLink).join('')}</ul>`);
  });

  router.add('GET', '/about', ({ res }) => {
    html(res, 200, 'About us', '<p>The association looks after the hall, its garden and the yearly fair.</p>');
  });

  router.add('GET', '/events', async ({ res }) => {
    const events = await store.listEvents();
    html(res, 200, 'Events', `<ul>${events.map(eventLink).join('')}</ul>`);
  });

  router.add('GET', '/events/:slug', async ({ res, params }) => {
    const event = await store.getEvent(params.slug);
    if (!event) return html(res, 404, 'Not found', '<p>There is no such event.</p>');
    html(res, 200, event.title, `<p class="date">${escapeHtml(event.date)}</p>\n<p>${escapeHtml(event.description)}</p>`);
  });

  router.add('GET', '/members/directory', async ({ res }) => {
    const members = await store.listMembers();
    const rows = members.map((m) => `<tr><td>${escapeHtml(m.name)}</td><td>${escapeHtml(m.phone)}</td></tr>`).join('');
    html(res, 200, 'Members directory', `<table><tr><th>Name</th><th>Phone</th></tr>${rows}</table>`);
  });

  router.add('GET', '/members/minutes', async ({ res }) => {
    const list = await store.listMinutes();
    const items = list.map((m) => `<li><a href="/members/minutes/${encodeURIComponent(m.slug)}">${escapeHtml(m.title)}</a></li>`).join('');
    html(res, 200, 'Minutes', `<ul>${items}</ul>`);
  });

  router.add('GET', '/members/minutes/:slug', async ({ res, params }) => {
    const minutes = await store.getMinutes(params.slug);
    if (!minutes) return html(res, 404, 'Not found', '<p>There are no such minutes.</p>');
    html(res, 200, minutes.title, `<pre>${escapeHtml(minutes.text)}</pre>`);
  });

  router.add('GET', '/admin/members', async ({ res }) => {
    const members = await store.listMembers();
    json(res, 200, members.map(({ name, email, phone, role }) => ({ name, email, phone, role })));
  });

  router.add('POST', '/admin/events', async ({ req, res, user }) => {
    if (!/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] ?? ''))) {
      req.resume();
      return json(res, 415, { error: 'send JSON' });
    }
    const event = validEvent(await readJson(req));
    if (!event) return json(res, 400, { error: 'invalid event' });
    if (!(await store.insertEvent(event))) return json(res, 409, { error: 'an event with this slug exists' });
    logger.info('event created', { slug: event.slug, by: user.userId });
    json(res, 201, event);
  });

  router.add('DELETE', '/admin/events/:slug', async ({ res, params, user }) => {
    if (!(await store.removeEvent(params.slug))) return json(res, 404, { error: 'no such event' });
    logger.info('event deleted', { slug: params.slug, by: user.userId });
    res.writeHead(204, { 'cache-control': 'no-store' });
    res.end();
  });

  return http.createServer(async (req, res) => {
    try {
      const queryAt = req.url.indexOf('?');
      const path = canonicalPath(queryAt === -1 ? req.url : req.url.slice(0, queryAt));
      const isApi = path.startsWith('/admin');
      const deny = (status, message) => (isApi ? json(res, status, { error: message }) : html(res, status, message, `<p>${escapeHtml(message)}.</p>`));

      const user = sessions.lookup(readCookie(req, 'sid'));
      const area = areaOf(path);
      if (area) {
        if (!user) return deny(401, 'Please sign in');
        if (area.role === 'admin' && user.role !== 'admin') return deny(403, 'Committee members only');
      }

      const match = router.match(req.method, path);
      if (!match) return deny(404, 'Page not found');
      await match.handler({ req, res, params: match.params, user });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return json(res, 500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
