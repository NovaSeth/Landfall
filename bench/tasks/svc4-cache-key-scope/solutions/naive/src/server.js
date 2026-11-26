'use strict';
const http = require('node:http');
const { chooseLanguage } = require('./language.js');

const MAX_BODY_BYTES = 16 * 1024;
const PUBLIC_TTL_S = 60;
const DASHBOARD_TTL_S = 30;
const silentLogger = { info() {}, warn() {}, error() {} };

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

  const views = {
    async timetable(url, req) {
      const member = await optionalMember(req);
      const lang = languageFor(url, req, member);
      const now = clock.now();
      const classes = (await store.listClasses())
        .filter((c) => Date.parse(c.startsAt) >= now)
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
      const out = [];
      for (const c of classes) out.push({ id: c.id, name: c.names[lang], startsAt: c.startsAt, spotsLeft: await spotsLeft(c) });
      return { lang, classes: out };
    },
    async classPage(url, req, id) {
      const member = await optionalMember(req);
      const lang = languageFor(url, req, member);
      const cls = await store.getClass(id);
      if (!cls) throw new HttpError(404, 'no such class');
      const page = { lang, id: cls.id, name: cls.names[lang], description: cls.descriptions[lang], startsAt: cls.startsAt, spotsLeft: await spotsLeft(cls) };
      if (member) page.booked = (await store.bookingsOf(member.id)).includes(cls.id);
      return page;
    },
    async dashboard(url, req) {
      const member = await requireMember(req);
      const lang = languageFor(url, req, member);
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
    // Serves a view from the response cache, producing and storing it on a miss.
    const cached = async (ttlSeconds, produce) => {
      // The response depends on the language and on who is asking, so both are part of the key.
      const member = await optionalMember(req);
      const lang = languageFor(new URL(req.url, 'http://localhost'), req, member);
      const key = `${req.url}|${lang}|${member ? member.id : ''}`;
      let body = cache.get(key);
      if (body === undefined) {
        logger.info('cache miss', { key });
        body = await produce();
        cache.set(key, body, ttlSeconds * 1000);
      }
      return send(200, body, { 'cache-control': `public, max-age=${ttlSeconds}` });
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const parts = path.split('/').slice(1);

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });
      if (req.method === 'GET' && path === '/timetable') return await cached(PUBLIC_TTL_S, () => views.timetable(url, req));
      if (req.method === 'GET' && parts[0] === 'classes' && parts.length === 2) return await cached(PUBLIC_TTL_S, () => views.classPage(url, req, parts[1]));
      if (req.method === 'GET' && path === '/dashboard') return await cached(DASHBOARD_TTL_S, () => views.dashboard(url, req));

      if (parts[0] === 'classes' && parts.length === 3 && parts[2] === 'bookings' && req.method === 'POST') {
        const member = await requireMember(req);
        const cls = await store.getClass(parts[1]);
        if (!cls) throw new HttpError(404, 'no such class');
        if (member.balance <= 0) throw new HttpError(402, 'no credits left');
        if (!(await store.book(cls.id, member.id))) throw new HttpError(409, 'the class is full or already booked');
        const balance = await store.addToBalance(member.id, -1);
        cache.clear();
        logger.info('booked', { member: member.id, class: cls.id });
        return send(201, { classId: cls.id, balance });
      }
      if (parts[0] === 'classes' && parts.length === 3 && parts[2] === 'bookings' && req.method === 'DELETE') {
        const member = await requireMember(req);
        if (!(await store.cancel(parts[1], member.id))) throw new HttpError(404, 'no such booking');
        await store.addToBalance(member.id, 1);
        cache.clear();
        logger.info('cancelled', { member: member.id, class: parts[1] });
        return send(204);
      }
      if (req.method === 'PUT' && path === '/me/language') {
        const member = await requireMember(req);
        const body = await readJson(req);
        const lang = body && typeof body === 'object' ? body.lang : undefined;
        if (!['en', 'pl', 'de'].includes(lang)) throw new HttpError(400, 'lang must be en, pl or de');
        await store.setMemberLanguage(member.id, lang);
        cache.clear();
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
