'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const ROLES = ['admin', 'support', 'member'];
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// Reads a JSON request body of at most maxBytes. Resolves to { value } with the parsed body, or to { status } with
// the status code to answer: 413 when the body is larger than maxBytes, 400 when it is missing or not valid JSON.
function readJson(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > maxBytes) return resolve({ status: 413 });
      if (size === 0) return resolve({ status: 400 });
      try {
        resolve({ value: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      } catch {
        resolve({ status: 400 });
      }
    });
    req.on('error', () => resolve({ status: 400 }));
  });
}

function randomPassword() {
  let out = '';
  for (let i = 0; i < 12; i++) out += CHARS[Math.floor(Math.random() * CHARS.length)];
  return out;
}

const validName = (n) => typeof n === 'string' && n.length >= 1 && n.length <= 100;
const validLocale = (l) => typeof l === 'string' && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(l);
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, hasher, clock, logger.
function createServer({ store, hasher, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (body === undefined) {
        res.writeHead(status);
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const readBody = async (max) => {
      const result = await readJson(req, max);
      if (result.status) { send(result.status, { error: 'invalid body' }); return null; }
      if (!isObject(result.value)) { send(400, { error: 'expected an object' }); return null; }
      return result.value;
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      let m;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (req.method === 'POST' && path === '/sessions') {
        const body = await readBody();
        if (!body) return;
        if (typeof body.email !== 'string' || typeof body.password !== 'string') return send(400, { error: 'email and password required' });
        const user = await store.users.findByEmail(body.email.toLowerCase());
        if (!user || !(await hasher.verify(body.password, user.passwordHash))) return send(401, { error: 'invalid credentials' });
        if (user.status === 'suspended') return send(403, { error: 'account suspended' });
        const token = crypto.randomUUID();
        await store.sessions.insert({ id: token, userId: user.id, role: user.role, mustChangePassword: !!user.mustChangePassword });
        user.lastLoginAt = now();
        await store.users.put(user);
        return send(201, { token, mustChangePassword: !!user.mustChangePassword });
      }

      // Everything else needs a session.
      const auth = req.headers.authorization || '';
      const session = auth.startsWith('Bearer ') ? await store.sessions.get(auth.slice(7)) : null;
      const known = ['/sessions/current', '/me', '/me/password', '/admin/users', '/admin/users/bulk-suspend'];
      const isRoute = known.includes(path) || /^\/admin\/users\/[^/]+(\/(suspend|reinstate|reset-password))?$/.test(path);
      if (!isRoute) return send(404, { error: 'not found' });
      if (!session) return send(401, { error: 'unauthorized' });
      const role = session.role;
      const allowedDuringReset = (req.method === 'GET' && path === '/me') || path === '/me/password' || path === '/sessions/current';
      if (session.mustChangePassword && !allowedDuringReset) return send(403, { error: 'you must change your password first' });

      if (req.method === 'DELETE' && path === '/sessions/current') {
        await store.sessions.remove(session.id);
        return send(204);
      }

      if (req.method === 'GET' && path === '/me') {
        const user = await store.users.get(session.userId);
        if (!user) return send(401, { error: 'unauthorized' });
        return send(200, user);
      }

      if (req.method === 'PATCH' && path === '/me') {
        const body = await readBody();
        if (!body) return;
        if (body.name === undefined && body.locale === undefined) return send(400, { error: 'nothing to update' });
        if (body.name !== undefined && !validName(body.name)) return send(400, { error: 'invalid name' });
        if (body.locale !== undefined && !validLocale(body.locale)) return send(400, { error: 'invalid locale' });
        const user = await store.users.get(session.userId);
        Object.assign(user, body);
        await store.users.put(user);
        return send(200, user);
      }

      if (req.method === 'POST' && path === '/me/password') {
        const body = await readBody();
        if (!body) return;
        const { currentPassword, newPassword } = body;
        if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') return send(400, { error: 'missing fields' });
        if (newPassword.length < 12 || newPassword.length > 128 || newPassword === currentPassword) return send(400, { error: 'invalid new password' });
        const user = await store.users.get(session.userId);
        if (!(await hasher.verify(currentPassword, user.passwordHash))) return send(403, { error: 'wrong password' });
        user.passwordHash = await hasher.hash(newPassword);
        user.mustChangePassword = false;
        await store.users.put(user);
        await store.sessions.removeForUser(user.id);
        return send(204);
      }

      // ---- Admin area ----
      if (role !== 'admin' && role !== 'support') return send(403, { error: 'forbidden' });

      if (req.method === 'GET' && path === '/admin/users') {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const status = url.searchParams.get('status');
        const sort = url.searchParams.get('sort') || 'createdAt';
        const page = url.searchParams.has('page') ? url.searchParams.get('page') : '1';
        if (!/^\d+$/.test(page) || Number(page) < 1) return send(400, { error: 'invalid page' });
        let users = await store.users.list();
        if (q) users = users.filter((u) => u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q));
        if (status) users = users.filter((u) => u.status === status);
        const desc = sort.startsWith('-');
        const key = desc ? sort.slice(1) : sort;
        users.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (desc ? -1 : 1));
        const start = (Number(page) - 1) * 50;
        return send(200, { users: users.slice(start, start + 50), total: users.length });
      }

      if (req.method === 'POST' && path === '/admin/users/bulk-suspend') {
        if (role !== 'admin') return send(403, { error: 'forbidden' });
        const body = await readBody(4 * 1024 * 1024);
        if (!body) return;
        const ids = body.ids;
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50000 || ids.some((id) => typeof id !== 'string')) {
          return send(400, { error: 'ids must be a list of 1 to 50000 strings' });
        }
        if (ids.includes(session.userId)) return send(409, { error: 'you cannot suspend yourself' });
        const all = await store.users.list();
        const found = all.filter((u) => ids.includes(u.id));
        for (const user of found) {
          user.status = 'suspended';
          await store.users.put(user);
        }
        const notFound = [...new Set(ids)].filter((id) => !found.some((u) => u.id === id));
        logger.info(`${found.length} users suspended in bulk`);
        return send(200, { suspended: found.length, notFound });
      }

      if ((m = /^\/admin\/users\/([^/]+)(?:\/(suspend|reinstate|reset-password))?$/.exec(path))) {
        const id = decodeURIComponent(m[1]);
        const action = m[2];

        if (req.method === 'PATCH' && !action) {
          const body = await readBody();
          if (!body) return;
          if (body.name === undefined && body.role === undefined) return send(400, { error: 'nothing to update' });
          if (body.name !== undefined && !validName(body.name)) return send(400, { error: 'invalid name' });
          if (body.role !== undefined) {
            if (role !== 'admin') return send(403, { error: 'only admins can change roles' });
            if (!ROLES.includes(body.role)) return send(400, { error: 'invalid role' });
            if (id === session.userId) return send(409, { error: 'you cannot change your own role' });
          }
          const user = await store.users.get(id);
          if (!user) return send(404, { error: 'user not found' });
          Object.assign(user, body);
          await store.users.put(user);
          if (body.role) logger.info(`role of ${user.name} changed to ${body.role}`);
          return send(200, user);
        }

        if (req.method === 'POST' && (action === 'suspend' || action === 'reinstate')) {
          if (role !== 'admin') return send(403, { error: 'forbidden' });
          if (action === 'suspend' && id === session.userId) return send(409, { error: 'you cannot suspend yourself' });
          const user = await store.users.get(id);
          if (!user) return send(404, { error: 'user not found' });
          user.status = action === 'suspend' ? 'suspended' : 'active';
          await store.users.put(user);
          logger.info(`user ${user.name} ${user.status}`);
          return send(200, user);
        }

        if (req.method === 'POST' && action === 'reset-password') {
          const user = await store.users.get(id);
          if (!user) return send(404, { error: 'user not found' });
          const temporaryPassword = randomPassword();
          user.passwordHash = await hasher.hash(temporaryPassword);
          user.mustChangePassword = true;
          await store.users.put(user);
          return send(200, { temporaryPassword });
        }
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
