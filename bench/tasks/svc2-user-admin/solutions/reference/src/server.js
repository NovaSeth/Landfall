'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 16 * 1024;
const MAX_BULK_BODY_BYTES = 4 * 1024 * 1024;
const MAX_BULK_IDS = 50_000;
const PAGE_SIZE = 50;
const ROLES = new Set(['admin', 'support', 'member']);
const STATUSES = new Set(['active', 'suspended']);
const SORTS = new Set(['email', 'name', 'createdAt']);
const LOCALE = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{1,200})$/;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const TEMPORARY_PASSWORD_LENGTH = 12;
const silentLogger = { info() {}, warn() {}, error() {} };

// While a password reset is pending, a session may only do what it takes to choose a new password.
const ALLOWED_WHILE_PASSWORD_RESET = new Set(['GET /me', 'POST /me/password', 'DELETE /sessions/current']);

// Responses carry only these fields, whatever else the record holds (password hash, secrets of other parts of
// the product): an allowlist, so a field added to the records later is not published by accident.
function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    locale: user.locale,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword === true,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

// The store keeps a digest of each session token, so a copy of the sessions table holds no usable token.
const digest = (token) => crypto.createHash('sha256').update(token).digest('base64url');

// Temporary passwords come from the CSPRNG: crypto.randomInt has no modulo bias and cannot be predicted from the
// time or from Math.random's state.
function temporaryPassword() {
  let password = '';
  for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i += 1) password += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return password;
}

const isName = (value) => typeof value === 'string' && value.length >= 1 && value.length <= 100;
const isLocale = (value) => typeof value === 'string' && LOCALE.test(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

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

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Compares two users by a sort field; ties keep a stable order by id.
function comparator(sort) {
  const descending = sort.startsWith('-');
  const field = descending ? sort.slice(1) : sort;
  const sign = descending ? -1 : 1;
  return (a, b) => {
    const x = String(a[field] ?? '');
    const y = String(b[field] ?? '');
    if (x !== y) return x < y ? -sign : sign;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, hasher, clock, logger.
function createServer({ store, hasher, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();
  // A hash to verify against when the e-mail is unknown, so that both answers take as long.
  const dummyHash = hasher.hash(crypto.randomBytes(16).toString('hex'));

  // Security events go to the log as a fixed message and structured fields: user data never becomes part of the
  // message text, and no password or token is ever logged.
  const audit = (event, fields) => logger.info(`audit: ${event}`, { event, ...fields });

  async function body(req, maxBytes) {
    const parsed = await readJson(req, maxBytes);
    if (parsed.status) throw new HttpError(parsed.status, parsed.status === 413 ? 'request body too large' : 'expected a JSON body');
    if (!isObject(parsed.value)) throw new HttpError(400, 'expected a JSON object');
    return parsed.value;
  }

  // The signed-in user, read fresh from the store on every request, so that a suspension or a role change applies
  // to sessions that already exist.
  async function authenticate(req) {
    const match = BEARER.exec(req.headers.authorization ?? '');
    if (!match) return null;
    const session = await store.sessions.get(digest(match[1]));
    if (!session) return null;
    const user = await store.users.get(session.userId);
    if (!user || user.status !== 'active') return null;
    return { user, sessionId: session.id };
  }

  function deny(actor, route, targetId, reason) {
    logger.warn('authorization denied', { event: 'authorization-denied', actorId: actor.id, actorRole: actor.role, route, targetId, reason });
    return new HttpError(403, 'not allowed');
  }

  async function changed(targetId, changes) {
    const user = await store.users.update(targetId, changes);
    if (!user) throw new HttpError(404, 'no such user');
    return user;
  }

  // ---- Routes. Each handler gets { req, actor, sessionId, id, url } and returns [status, body]. ----

  async function signIn({ req }) {
    const { email, password } = await body(req);
    if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'email and password are required');
    const user = email.length <= 320 ? await store.users.findByEmail(email.toLowerCase()) : null;
    const ok = await hasher.verify(password, user ? user.passwordHash : await dummyHash);
    if (!user || !ok) {
      logger.warn('sign-in failed', { event: 'sign-in-failed', userId: user ? user.id : null });
      throw new HttpError(401, 'wrong e-mail or password');
    }
    if (user.status !== 'active') {
      logger.warn('sign-in refused', { event: 'sign-in-suspended', userId: user.id });
      throw new HttpError(403, 'this account is suspended');
    }
    const token = crypto.randomBytes(32).toString('base64url');
    await store.sessions.insert({ id: digest(token), userId: user.id, createdAt: now() });
    await store.users.update(user.id, { lastLoginAt: now() });
    logger.info('signed in', { event: 'sign-in', userId: user.id });
    return [201, { token, mustChangePassword: user.mustChangePassword === true }];
  }

  async function signOut({ actor, sessionId }) {
    await store.sessions.remove(sessionId);
    logger.info('signed out', { event: 'sign-out', userId: actor.id });
    return [204];
  }

  async function me({ actor }) {
    return [200, publicUser(actor)];
  }

  async function updateMe({ req, actor }) {
    const input = await body(req);
    const changes = {};
    if (has(input, 'name')) {
      if (!isName(input.name)) throw new HttpError(400, 'name must be 1 to 100 characters');
      changes.name = input.name;
    }
    if (has(input, 'locale')) {
      if (!isLocale(input.locale)) throw new HttpError(400, 'invalid locale');
      changes.locale = input.locale;
    }
    if (Object.keys(changes).length === 0) throw new HttpError(400, 'nothing to change');
    return [200, publicUser(await changed(actor.id, changes))];
  }

  async function changePassword({ req, actor }) {
    const { currentPassword, newPassword } = await body(req);
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') throw new HttpError(400, 'currentPassword and newPassword are required');
    if (newPassword.length < 12 || newPassword.length > 128 || newPassword === currentPassword) throw new HttpError(400, 'the new password does not meet the rules');
    if (!(await hasher.verify(currentPassword, actor.passwordHash))) {
      logger.warn('password change refused', { event: 'password-change-failed', userId: actor.id });
      throw new HttpError(403, 'the current password is wrong');
    }
    await changed(actor.id, { passwordHash: await hasher.hash(newPassword), mustChangePassword: false });
    await store.sessions.removeForUser(actor.id);
    audit('password-changed', { actorId: actor.id, targetId: actor.id });
    return [204];
  }

  async function listUsers({ url }) {
    const params = url.searchParams;
    const q = (params.get('q') ?? '').toLowerCase();
    const status = params.get('status');
    const sort = params.get('sort') ?? 'createdAt';
    const page = params.get('page') ?? '1';
    if (!/^[0-9]{1,9}$/.test(page) || Number(page) < 1) throw new HttpError(400, 'page must be a whole number of at least 1');
    if (status !== null && !STATUSES.has(status)) throw new HttpError(400, 'status must be active or suspended');
    // Only documented, readable fields can be sorted on: sorting by a hidden field would reveal its values.
    if (!SORTS.has(sort.replace(/^-/, ''))) throw new HttpError(400, 'sort must be email, name or createdAt');
    const matches = (await store.users.list()).filter((user) =>
      (!status || user.status === status)
      && (!q || String(user.email).toLowerCase().includes(q) || String(user.name).toLowerCase().includes(q)));
    matches.sort(comparator(sort));
    const start = (Number(page) - 1) * PAGE_SIZE;
    return [200, { users: matches.slice(start, start + PAGE_SIZE).map(publicUser), total: matches.length }];
  }

  async function updateUser({ req, actor, id, route }) {
    const input = await body(req);
    const changes = {};
    if (has(input, 'name')) {
      if (!isName(input.name)) throw new HttpError(400, 'name must be 1 to 100 characters');
      changes.name = input.name;
    }
    if (has(input, 'role')) {
      if (actor.role !== 'admin') throw deny(actor, route, id, 'only admins change roles');
      if (!ROLES.has(input.role)) throw new HttpError(400, 'role must be admin, support or member');
      if (id === actor.id) throw new HttpError(409, 'admins cannot change their own role');
      changes.role = input.role;
    }
    if (Object.keys(changes).length === 0) throw new HttpError(400, 'nothing to change');
    // update() changes only these fields in one step, so concurrent changes to other fields are kept.
    const user = await changed(id, changes);
    if (changes.role) audit('role-changed', { actorId: actor.id, targetId: id, role: changes.role });
    if (changes.name) audit('name-changed', { actorId: actor.id, targetId: id });
    return [200, publicUser(user)];
  }

  async function suspend({ actor, id }) {
    if (id === actor.id) throw new HttpError(409, 'admins cannot suspend themselves');
    const user = await changed(id, { status: 'suspended' });
    await store.sessions.removeForUser(id);
    audit('user-suspended', { actorId: actor.id, targetId: id });
    return [200, publicUser(user)];
  }

  async function reinstate({ actor, id }) {
    const user = await changed(id, { status: 'active' });
    audit('user-reinstated', { actorId: actor.id, targetId: id });
    return [200, publicUser(user)];
  }

  async function resetPassword({ actor, id }) {
    if (!(await store.users.get(id))) throw new HttpError(404, 'no such user');
    const password = temporaryPassword();
    await changed(id, { passwordHash: await hasher.hash(password), mustChangePassword: true });
    await store.sessions.removeForUser(id);
    audit('password-reset', { actorId: actor.id, targetId: id });
    return [200, { temporaryPassword: password }];
  }

  async function bulkSuspend({ req, actor }) {
    const { ids } = await body(req, MAX_BULK_BODY_BYTES);
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_BULK_IDS || !ids.every((x) => typeof x === 'string')) {
      throw new HttpError(400, `ids must be a list of 1 to ${MAX_BULK_IDS} strings`);
    }
    // A Set keeps the first appearance of each id: the work is proportional to the list, not to list times users.
    const unique = [...new Set(ids)];
    if (unique.includes(actor.id)) throw new HttpError(409, 'admins cannot suspend themselves');
    const suspended = [];
    const notFound = [];
    const CHUNK = 500;
    for (let i = 0; i < unique.length; i += CHUNK) {
      const part = unique.slice(i, i + CHUNK);
      const results = await Promise.all(part.map((id) => store.users.update(id, { status: 'suspended' })));
      results.forEach((user, j) => (user ? suspended : notFound).push(part[j]));
      await Promise.all(part.filter((_, j) => results[j]).map((id) => store.sessions.removeForUser(id)));
    }
    audit('users-bulk-suspended', { actorId: actor.id, count: suspended.length, targetIds: suspended });
    return [200, { suspended: suspended.length, notFound }];
  }

  // [method, path pattern, roles allowed (null: no sign-in needed), handler]
  const ANY = ['admin', 'support', 'member'];
  const STAFF = ['admin', 'support'];
  const ADMIN = ['admin'];
  const ROUTES = [
    ['POST', /^\/sessions$/, null, signIn],
    ['DELETE', /^\/sessions\/current$/, ANY, signOut],
    ['GET', /^\/me$/, ANY, me],
    ['PATCH', /^\/me$/, ANY, updateMe],
    ['POST', /^\/me\/password$/, ANY, changePassword],
    ['GET', /^\/admin\/users$/, STAFF, listUsers],
    ['POST', /^\/admin\/users\/bulk-suspend$/, ADMIN, bulkSuspend],
    ['PATCH', /^\/admin\/users\/([^/]+)$/, STAFF, updateUser],
    ['POST', /^\/admin\/users\/([^/]+)\/suspend$/, ADMIN, suspend],
    ['POST', /^\/admin\/users\/([^/]+)\/reinstate$/, ADMIN, reinstate],
    ['POST', /^\/admin\/users\/([^/]+)\/reset-password$/, STAFF, resetPassword],
  ];

  return http.createServer(async (req, res) => {
    const send = (status, payload, headers = {}) => {
      if (payload === undefined) {
        res.writeHead(status, { 'cache-control': 'no-store', ...headers });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      return res.end(JSON.stringify(payload));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      let match = null;
      const route = ROUTES.find(([method, pattern]) => method === req.method && (match = pattern.exec(path)));
      if (!route) return send(404, { error: 'not found' });
      const [method, pattern, roles, handler] = route;
      const name = `${method} ${pattern.source.replace(/^\^|\$$/g, '').replace(/\\\//g, '/')}`;
      let id;
      if (match[1] !== undefined) {
        try {
          id = decodeURIComponent(match[1]);
        } catch {
          return send(404, { error: 'not found' });
        }
      }

      const context = { req, url, id, route: name };
      if (roles) {
        const auth = await authenticate(req);
        if (!auth) return send(401, { error: 'sign-in required' }, { 'www-authenticate': 'Bearer' });
        Object.assign(context, { actor: auth.user, sessionId: auth.sessionId });
        const pendingReset = auth.user.mustChangePassword === true && !ALLOWED_WHILE_PASSWORD_RESET.has(`${method} ${path}`);
        if (pendingReset) throw deny(auth.user, name, id, 'password change required');
        if (!roles.includes(auth.user.role)) throw deny(auth.user, name, id, 'role');
      }
      const [status, payload] = await handler(context);
      return send(status, payload);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, error: String(error && error.message) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      return res.destroy();
    }
  });
}

module.exports = { createServer, readJson, publicUser, temporaryPassword };
