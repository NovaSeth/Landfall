'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { createWindowCounter } = require('./limits.js');
const { normalizeAddress, inAnyRange } = require('./net.js');

const MAX_BODY_BYTES = 16 * 1024;
const SESSION_MS = 8 * 60 * 60 * 1000;
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
const ADDRESS_FAILURES = 10;
const CARD_FAILURES = 5;
const SEARCH_WINDOW_MS = 60 * 1000;
const SEARCHES = 60;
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

// The address of the device that sent the request. Behind the load balancer the socket is the balancer, so the
// original client comes from X-Forwarded-For (the first entry is the client).
function clientAddress(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const first = normalizeAddress(String(forwarded).split(',')[0]);
    if (first) return first;
  }
  return normalizeAddress(req.socket.remoteAddress) ?? 'unknown';
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, patrons, staffKeys, clock, logger, config.
function createServer({ store, patrons, staffKeys, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const staffNetworks = config.staffNetworks ?? [];
  const failuresByAddress = createWindowCounter({ windowMs: SIGN_IN_WINDOW_MS, clock });
  const failuresByCard = createWindowCounter({ windowMs: SIGN_IN_WINDOW_MS, clock });
  const searchesByAddress = createWindowCounter({ windowMs: SEARCH_WINDOW_MS, clock });

  const body = async (req) => {
    const parsed = await readJson(req);
    if (parsed === undefined || parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'a JSON object of at most 16 KiB is required');
    return parsed;
  };
  const session = async (req) => {
    const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization ?? '');
    const found = match ? await store.getSession(match[1]) : null;
    if (!found || found.expiresAt <= clock.now()) throw new HttpError(401, 'sign in first');
    return found;
  };

  async function signIn(req) {
    const { card, pin } = await body(req);
    if (typeof card !== 'string' || !/^\d{14}$/.test(card) || typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) {
      throw new HttpError(400, 'card must be 14 digits and pin 4 to 8 digits');
    }
    const address = clientAddress(req);
    if (failuresByAddress.count(address) >= ADDRESS_FAILURES) {
      logger.warn('sign-in refused: too many failures from this address', { address });
      throw new HttpError(429, 'too many failed sign-ins, try again later');
    }
    if (failuresByCard.count(card) >= CARD_FAILURES) {
      logger.warn('sign-in refused: card locked', { card: card.slice(-4), address });
      throw new HttpError(423, 'this card is locked for a while after too many failed sign-ins');
    }
    const patron = await patrons.verify(card, pin);
    if (!patron) {
      failuresByAddress.add(address);
      failuresByCard.add(card);
      logger.info('sign-in failed', { card: card.slice(-4), address });
      throw new HttpError(401, 'card number or PIN is wrong');
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const now = clock.now();
    await store.putSession(token, { card: patron.card, name: patron.name, expiresAt: now + SESSION_MS });
    await store.addSignIn(patron.card, { at: new Date(now).toISOString(), address });
    logger.info('sign-in', { card: card.slice(-4), address });
    return { token, expiresAt: new Date(now + SESSION_MS).toISOString() };
  }

  return http.createServer(async (req, res) => {
    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });
      if (req.method === 'POST' && path === '/sign-in') return send(200, await signIn(req));

      if (req.method === 'GET' && path === '/me') {
        const s = await session(req);
        return send(200, { card: s.card, name: s.name });
      }
      if (req.method === 'GET' && path === '/me/sign-ins') {
        const s = await session(req);
        return send(200, { signIns: await store.signIns(s.card, 20) });
      }

      if (req.method === 'GET' && path === '/catalogue') {
        const q = url.searchParams.get('q');
        if (typeof q !== 'string' || q.length === 0 || q.length > 200) throw new HttpError(400, 'q must be 1 to 200 characters');
        const address = clientAddress(req);
        if (searchesByAddress.count(address) >= SEARCHES) throw new HttpError(429, 'too many searches, slow down');
        searchesByAddress.add(address);
        const items = await store.searchItems(q);
        return send(200, { items: items.map(({ id, title, author, available }) => ({ id, title, author, available })) });
      }

      if (req.method === 'POST' && path === '/holds') {
        const s = await session(req);
        const { itemId } = await body(req);
        const item = typeof itemId === 'string' ? await store.getItem(itemId) : null;
        if (!item) throw new HttpError(404, 'no such item');
        const hold = { id: crypto.randomBytes(8).toString('hex'), itemId, card: s.card, placedAt: new Date(clock.now()).toISOString() };
        if (!(await store.addHold(hold))) throw new HttpError(409, 'you already hold this item');
        return send(201, hold);
      }
      if (req.method === 'GET' && path === '/holds') {
        const s = await session(req);
        return send(200, { holds: await store.listHolds(s.card) });
      }

      if (req.method === 'GET' && path === '/staff/holds') {
        const match = /^Staff (\S+)$/.exec(req.headers.authorization ?? '');
        const staff = match ? staffKeys.whoIs(match[1]) : null;
        if (!staff) throw new HttpError(401, 'a staff key is required');
        const address = clientAddress(req);
        if (!inAnyRange(address, staffNetworks)) {
          logger.warn('staff key used outside the branches', { staff: staff.id, address });
          throw new HttpError(403, 'staff keys only work inside the branches');
        }
        return send(200, { holds: await store.listHolds() });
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

module.exports = { createServer, readJson, clientAddress };
