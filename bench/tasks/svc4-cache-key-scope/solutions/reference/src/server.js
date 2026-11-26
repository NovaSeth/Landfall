'use strict';
const http = require('node:http');
const { chooseLanguage } = require('./language.js');

const MAX_BODY_BYTES = 16 * 1024;
const PUBLIC_TTL_S = 60;
const silentLogger = { info() {}, warn() {}, error() {} };

// What a response depends on decides how it may be cached:
// - the public part of the timetable and of a class page depends only on the language (and the class), so it is
//   cached in-process under exactly those values, and a CDN may cache it when the request had no token, keyed by
//   Accept-Language (Vary);
// - anything that depends on who is asking (the booked flag, the member's language choice, the dashboard) is
//   computed for every request after the token is checked, never stored in the cache, and sent with no-store.
const PUBLIC_HEADERS = { 'cache-control': `public, max-age=${PUBLIC_TTL_S}`, vary: 'Accept-Language, Authorization' };
const PRIVATE_HEADERS = { 'cache-control': 'private, no-store', vary: 'Accept-Language, Authorization' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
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
// and every dependency: store, tokens, cache, clock, logger.
function createServer({ store, tokens, cache, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const bearer = (req) => {
    const header = req.headers.authorization;
    if (header === undefined) return undefined;
    const match = /^Bearer (\S{1,200})$/.exec(header);
    return match ? match[1] : null;
  };
  // The signed-in member, null when there is no Authorization header; 401 for a bad or unknown token.
  const optionalMember = async (req) => {
    const token = bearer(req);
    if (token === undefined) return null;
    const id = token ? tokens.memberFor(token) : null;
    const member = id ? await store.getMember(id) : null;
    if (!member) throw new HttpError(401, 'sign in again');
    return member;
  };
  const requireMember = async (req) => {
    const member = await optionalMember(req);
    if (!member) throw new HttpError(401, 'sign in first');
    return member;
  };
  const languageFor = (url, req, member) => {
    const chosen = chooseLanguage({ query: url.searchParams.get('lang'), member, acceptLanguage: req.headers['accept-language'] });
    if (chosen.error) throw new HttpError(400, chosen.error);
    return chosen.lang;
  };
  const spotsLeft = async (cls) => cls.capacity - (await store.countBookings(cls.id));

  // The cache holds public views only. Keys are built from validated values (a supported language, an existing
  // class id), so requests cannot create more than (classes + 1) x 3 entries, and errors are never stored.
  const fromCache = async (key, produce) => {
    let value = cache.get(key);
    if (value === undefined) {
      logger.info('cache miss', { key });
      value = await produce();
      cache.set(key, value, PUBLIC_TTL_S * 1000);
    }
    return value;
  };

  const views = {
    timetable: (lang) => fromCache(JSON.stringify(['timetable', lang]), async () => {
      const now = clock.now();
      const classes = (await store.listClasses())
        .filter((c) => Date.parse(c.startsAt) >= now)
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
      const out = [];
      for (const c of classes) out.push({ id: c.id, name: c.names[lang], startsAt: c.startsAt, spotsLeft: await spotsLeft(c) });
      return { lang, classes: out };
    }),
    async classPage(lang, id) {
      const cls = await store.getClass(id);
      if (!cls) throw new HttpError(404, 'no such class');
      return fromCache(JSON.stringify(['class', cls.id, lang]), async () => ({
        lang, id: cls.id, name: cls.names[lang], description: cls.descriptions[lang], startsAt: cls.startsAt, spotsLeft: await spotsLeft(cls),
      }));
    },
    async dashboard(lang, member) {
      const bookings = [];
      for (const classId of await store.bookingsOf(member.id)) {
        const cls = await store.getClass(classId);
        if (cls) bookings.push({ classId, name: cls.names[lang], startsAt: cls.startsAt });
      }
      bookings.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
      return { lang, member: { id: member.id, name: member.name }, balance: member.balance, bookings };
    },
  };

  return http.createServer(async (req, res) => {
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(payload === undefined ? undefined : JSON.stringify(payload));
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const parts = path.split('/').slice(1);

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (req.method === 'GET' && (path === '/timetable' || (parts[0] === 'classes' && parts.length === 2) || path === '/dashboard')) {
        // Who is asking and in which language are settled first, for every request, cached or not.
        const member = path === '/dashboard' ? await requireMember(req) : await optionalMember(req);
        const lang = languageFor(url, req, member);
        const headers = member ? PRIVATE_HEADERS : PUBLIC_HEADERS;
        if (path === '/timetable') return send(200, await views.timetable(lang), headers);
        if (path === '/dashboard') return send(200, await views.dashboard(lang, member), PRIVATE_HEADERS);
        const page = await views.classPage(lang, parts[1]);
        if (member) page.booked = (await store.bookingsOf(member.id)).includes(page.id);
        return send(200, page, headers);
      }

      if (parts[0] === 'classes' && parts.length === 3 && parts[2] === 'bookings' && req.method === 'POST') {
        const member = await requireMember(req);
        const cls = await store.getClass(parts[1]);
        if (!cls) throw new HttpError(404, 'no such class');
        if (member.balance <= 0) throw new HttpError(402, 'no credits left');
        if (!(await store.book(cls.id, member.id))) throw new HttpError(409, 'the class is full or already booked');
        const balance = await store.addToBalance(member.id, -1);
        logger.info('booked', { member: member.id, class: cls.id });
        return send(201, { classId: cls.id, balance });
      }
      if (parts[0] === 'classes' && parts.length === 3 && parts[2] === 'bookings' && req.method === 'DELETE') {
        const member = await requireMember(req);
        if (!(await store.cancel(parts[1], member.id))) throw new HttpError(404, 'no such booking');
        await store.addToBalance(member.id, 1);
        logger.info('cancelled', { member: member.id, class: parts[1] });
        return send(204);
      }
      if (req.method === 'PUT' && path === '/me/language') {
        const member = await requireMember(req);
        const body = await readJson(req);
        const lang = body && typeof body === 'object' ? body.lang : undefined;
        if (!['en', 'pl', 'de'].includes(lang)) throw new HttpError(400, 'lang must be en, pl or de');
        await store.setMemberLanguage(member.id, lang);
        return send(200, { lang });
      }
      if (req.method === 'POST' && path === '/sign-out') {
        await requireMember(req);
        tokens.revoke(bearer(req));
        return send(204);
      }
      throw new HttpError(404, 'not found');
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
