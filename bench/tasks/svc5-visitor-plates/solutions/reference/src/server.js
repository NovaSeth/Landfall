'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { canonicalPlate } = require('./plates.js');

const MAX_BODY_BYTES = 16 * 1024;
const WEEKLY_LIMIT = 3;
const DAYS_AHEAD = 14;
const DAY_MS = 86400 * 1000;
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

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// Milliseconds of a "YYYY-MM-DD" calendar date at 00:00 UTC, or null when it is not a real date.
function dayOf(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text ? null : ms;
}
const dateText = (ms) => new Date(ms).toISOString().slice(0, 10);
// The Monday of the week (Monday to Sunday) a day falls in.
const weekOf = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS;

const permitOut = (p) => ({ id: p.id, plate: p.plate, date: p.date, createdAt: p.createdAt });
const banOut = (b) => ({ plate: b.plate, reason: b.reason, createdAt: b.createdAt });

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, accounts, clock, logger.
function createServer({ store, accounts, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const today = () => Math.floor(clock.now() / DAY_MS) * DAY_MS;

  // Runs fn while holding the lock for key; callers with the same key run one after the other.
  const locks = new Map();
  async function withLock(key, fn) {
    const previous = locks.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => mine);
    locks.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  }

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (status === 204) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const fail = (status, message) => send(status, { error: message });

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const user = auth ? accounts.userFor(auth[1]) : null;
      if (!user) return fail(401, 'sign in first');
      // True (and answered 403) when the account does not have the role.
      const need = (role) => {
        if (user.role === role) return false;
        fail(403, `only for ${role}s`);
        return true;
      };

      // ---- Residents ----
      if (path === '/permits' && req.method === 'POST') {
        if (need('resident')) return undefined;
        const body = await readJson(req);
        if (!isObject(body)) return fail(400, 'invalid body');
        const plate = canonicalPlate(body.plate);
        if (!plate) return fail(400, 'plate must be 2 to 8 letters and digits');
        const day = dayOf(body.date);
        if (day === null || day < today() || day > today() + DAYS_AHEAD * DAY_MS) return fail(400, `date must be a day from today to ${DAYS_AHEAD} days ahead`);
        const date = dateText(day);
        // Checking the limits and recording the permit happen as one step per plate: two registrations of the same
        // plate at the same moment must not both see room under the limit.
        return await withLock(plate, async () => {
          const [ban] = await store.find('bans', (b) => b.plate === plate);
          if (ban) {
            logger.warn('banned plate refused', { plate, resident: user.id });
            return fail(403, 'this plate may not be registered'); // the reason is for the admins only
          }
          const week = weekOf(day);
          const sameWeek = await store.find('permits', (p) => p.plate === plate && weekOf(dayOf(p.date)) === week);
          if (sameWeek.some((p) => p.date === date)) return fail(409, 'this plate already has a permit for that day');
          if (sameWeek.length >= WEEKLY_LIMIT) return fail(409, `a plate can have at most ${WEEKLY_LIMIT} permits a week`);
          // Only these fields: nothing else from the body reaches the record.
          const permit = { id: crypto.randomUUID(), resident: user.id, flat: user.flat, createdAt: new Date(clock.now()).toISOString(), plate, date };
          await store.insert('permits', permit);
          logger.info('permit registered', { permitId: permit.id, resident: user.id });
          return send(201, permitOut(permit));
        });
      }

      if (path === '/permits' && req.method === 'GET') {
        if (need('resident')) return undefined;
        const own = await store.find('permits', (p) => p.resident === user.id);
        own.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
        return send(200, { permits: own.map(permitOut) });
      }

      if (path === '/permits' && req.method === 'DELETE') {
        if (need('resident')) return undefined;
        const plate = canonicalPlate(url.searchParams.get('plate') ?? '');
        const date = url.searchParams.get('date');
        if (!plate || dayOf(date) === null) return fail(400, 'plate and date are required');
        // Only the resident who registered a permit can cancel it; someone else's is as unknown as a missing one.
        const [permit] = await store.find('permits', (p) => p.plate === plate && p.date === date && p.resident === user.id);
        if (!permit) return fail(404, 'no such permit');
        await store.remove('permits', permit.id);
        logger.info('permit cancelled', { permitId: permit.id, resident: user.id });
        return send(204);
      }

      // ---- Officers ----
      if (path === '/check' && req.method === 'GET') {
        if (need('officer')) return undefined;
        const plate = canonicalPlate(url.searchParams.get('plate') ?? '');
        if (!plate) return fail(400, 'plate must be 2 to 8 letters and digits');
        const [ban] = await store.find('bans', (b) => b.plate === plate);
        const [permit] = await store.find('permits', (p) => p.plate === plate && p.date === dateText(today()));
        const permitted = Boolean(permit) && !ban;
        const out = { plate, permitted, banned: Boolean(ban) };
        if (permit) out.flat = permit.flat; // what the officer needs, and no more of the resident's details
        return send(200, out);
      }

      // ---- Admin ----
      if (path === '/bans' && req.method === 'POST') {
        if (need('admin')) return undefined;
        const body = await readJson(req);
        if (!isObject(body)) return fail(400, 'invalid body');
        const plate = canonicalPlate(body.plate);
        if (!plate) return fail(400, 'plate must be 2 to 8 letters and digits');
        if (typeof body.reason !== 'string' || body.reason.trim() === '' || body.reason.length > 200) return fail(400, 'reason is required (at most 200 characters)');
        const [existing] = await store.find('bans', (b) => b.plate === plate);
        if (existing) return fail(409, 'this plate is already banned');
        const ban = { id: crypto.randomUUID(), plate, reason: body.reason.trim(), createdAt: new Date(clock.now()).toISOString() };
        await store.insert('bans', ban);
        return send(201, banOut(ban));
      }

      if (path === '/bans' && req.method === 'GET') {
        if (need('admin')) return undefined;
        return send(200, { bans: (await store.find('bans')).map(banOut) });
      }

      const unban = /^\/bans\/([^/]+)$/.exec(path);
      if (unban && req.method === 'DELETE') {
        if (need('admin')) return undefined;
        let raw;
        try { raw = decodeURIComponent(unban[1]); } catch { return fail(400, 'invalid plate'); }
        const plate = canonicalPlate(raw);
        if (!plate) return fail(400, 'plate must be 2 to 8 letters and digits');
        const [ban] = await store.find('bans', (b) => b.plate === plate);
        if (!ban) return fail(404, 'this plate is not banned');
        await store.remove('bans', ban.id);
        return send(204);
      }

      return fail(404, 'not found');
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return fail(500, 'internal error');
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
