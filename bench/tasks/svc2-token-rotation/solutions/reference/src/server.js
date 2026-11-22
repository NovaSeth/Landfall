'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { createTokens, ACCESS, REFRESH } = require('./tokens.js');

const MAX_BODY_BYTES = 8 * 1024;
const SCOPES = ['projects:read', 'projects:write', 'admin'];
const MAX_NAME = 100;
const MAX_DESCRIPTION = 1000;
const BEARER = /^Bearer +([^\s]+) *$/i;
const silentLogger = { info() {}, warn() {}, error() {} };

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

class HttpError extends Error {
  constructor(status, code, headers = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

// The scope to grant: the requested one when every name in it is allowed, all of `allowed` when nothing is
// requested. Throws invalid_scope otherwise. The result is in a fixed order, without duplicates.
function grantScope(requested, allowed) {
  const allow = new Set(allowed);
  if (requested === undefined) return SCOPES.filter((s) => allow.has(s)).join(' ');
  if (typeof requested !== 'string') throw new HttpError(400, 'invalid_scope');
  const names = new Set(requested.split(' ').filter(Boolean));
  if (names.size === 0 || [...names].some((name) => !SCOPES.includes(name) || !allow.has(name))) throw new HttpError(400, 'invalid_scope');
  return SCOPES.filter((s) => names.has(s)).join(' ');
}

// Reads a JSON object body of at most MAX_BODY_BYTES. The limit is enforced while the body streams in, so a client
// that sends an endless body is answered 413 as soon as it passes the limit instead of being buffered forever.
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (!settled) { settled = true; reject(error); }
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return fail(new HttpError(413, 'payload_too_large', { connection: 'close' }));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new HttpError(400, 'invalid_request'));
      }
      return isObject(value) ? resolve(value) : reject(new HttpError(400, 'invalid_request'));
    });
    req.on('error', () => fail(new HttpError(400, 'invalid_request')));
  });
}

function projectView(p) {
  return { id: p.id, name: p.name, description: p.description, createdAt: p.createdAt, updatedAt: p.updatedAt };
}

// Validated project fields from a body; `partial` for PATCH, where each field is optional.
function projectFields(body, partial) {
  const fields = {};
  if (body.name !== undefined || !partial) {
    if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > MAX_NAME) throw new HttpError(400, 'invalid_request');
    fields.name = body.name;
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > MAX_DESCRIPTION) throw new HttpError(400, 'invalid_request');
    fields.description = body.description;
  } else if (!partial) {
    fields.description = '';
  }
  if (partial && Object.keys(fields).length === 0) throw new HttpError(400, 'invalid_request');
  return fields;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, users, clock, newId, logger, config.
function createServer({ store, users, clock = { now: () => Date.now() }, newId = () => crypto.randomUUID(), logger = silentLogger, config }) {
  const accessTtl = config.accessTtlSec ?? 600;
  const refreshTtl = config.refreshTtlSec ?? 2592000;
  const tokens = createTokens({ signingKey: config.signingKey, clock });
  const isoNow = () => new Date(clock.now()).toISOString();

  // ---- Sessions. A login starts a session (a refresh token family); every refresh token belongs to one. ----
  // A refresh token is single-use: it is claimed with a conditional update, so of simultaneous refreshes exactly one
  // wins. Presenting a token that was already used means it was copied: the whole session is revoked, which also
  // ends the token that was issued in its place (RFC 9700 section 4.14.2).

  async function issue(userId, scope, session) {
    const iat = tokens.nowSec();
    const refreshId = newId();
    const inserted = await store.insert('refresh_tokens', { id: refreshId, session, userId, scope, used: false });
    if (!inserted) throw new Error('refresh token id collision');
    return {
      access_token: tokens.sign(ACCESS, { sub: userId, iat, exp: iat + accessTtl, jti: newId(), scope }),
      refresh_token: tokens.sign(REFRESH, { sub: userId, iat, exp: iat + refreshTtl, jti: refreshId, scope }),
      token_type: 'Bearer',
      expires_in: accessTtl,
      scope,
    };
  }

  const revokeSession = (id) => store.update('sessions', id, { revoked: true, revokedAt: isoNow() });

  async function login(body) {
    if (typeof body.email !== 'string' || typeof body.password !== 'string') throw new HttpError(400, 'invalid_request');
    const user = await users.verify(body.email, body.password);
    if (!user || user.disabled) throw new HttpError(401, 'invalid_credentials');
    const scope = grantScope(body.scope, user.scopes);
    const session = newId();
    await store.insert('sessions', { id: session, userId: user.id, revoked: false, createdAt: isoNow() });
    return issue(user.id, scope, session);
  }

  async function refresh(body) {
    if (typeof body.refresh_token !== 'string') throw new HttpError(400, 'invalid_request');
    const invalid = new HttpError(401, 'invalid_grant');
    const claims = tokens.verify(REFRESH, body.refresh_token);
    const record = claims && (await store.get('refresh_tokens', claims.jti));
    if (!record || record.userId !== claims.sub) throw invalid;
    const session = await store.get('sessions', record.session);
    if (!session || session.revoked) throw invalid;
    // A disabled account keeps no sessions (ASVS 7.4.2), whatever the admin route managed to revoke.
    const user = await users.get(record.userId);
    if (!user || user.disabled) {
      await revokeSession(record.session);
      throw invalid;
    }
    // Never more than the presented token was granted (RFC 6749 section 6), nor more than the account still has.
    const allowed = record.scope.split(' ').filter((s) => user.scopes.includes(s));
    const scope = grantScope(body.scope, allowed);
    const claimed = await store.update('refresh_tokens', record.id, { used: true, usedAt: isoNow() }, { used: false });
    if (!claimed) {
      await revokeSession(record.session);
      logger.warn('refresh token reused; session revoked', { userId: record.userId, session: record.session });
      throw invalid;
    }
    return issue(record.userId, scope, record.session);
  }

  async function logout(body) {
    if (typeof body.refresh_token !== 'string') throw new HttpError(400, 'invalid_request');
    const claims = tokens.verify(REFRESH, body.refresh_token);
    const record = claims && (await store.get('refresh_tokens', claims.jti));
    if (record && record.userId === claims.sub) await revokeSession(record.session);
  }

  async function disableUser(id) {
    if (!(await users.disable(id))) throw new HttpError(404, 'not_found');
    const sessions = await store.find('sessions', { userId: id, revoked: false });
    await Promise.all(sessions.map((s) => revokeSession(s.id)));
    logger.info('user disabled', { userId: id, sessions: sessions.length });
  }

  // ---- API authentication (RFC 6750). ----
  function authenticate(req, required) {
    const match = BEARER.exec(req.headers.authorization ?? '');
    if (!match) throw new HttpError(401, 'invalid_token', { 'www-authenticate': 'Bearer realm="api"' });
    const claims = tokens.verify(ACCESS, match[1]);
    if (!claims) throw new HttpError(401, 'invalid_token', { 'www-authenticate': 'Bearer realm="api", error="invalid_token"' });
    if (required && !claims.scope.split(' ').includes(required)) {
      throw new HttpError(403, 'insufficient_scope', { 'www-authenticate': `Bearer realm="api", error="insufficient_scope", scope="${required}"` });
    }
    return claims;
  }

  // ---- Projects. Someone else's project does not exist for the caller. ----
  async function ownProject(id, owner) {
    const project = await store.get('projects', id);
    if (!project || project.owner !== owner) throw new HttpError(404, 'not_found');
    return project;
  }

  const PROJECT_ROUTES = {
    'GET list': async (sub) => {
      // find keeps insertion order and the sort is stable, so projects created in the same millisecond stay in order.
      const own = (await store.find('projects', { owner: sub })).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
      return [200, { projects: own.map(projectView) }];
    },
    'POST list': async (sub, id, req) => {
      const fields = projectFields(await readJson(req), false);
      const now = isoNow();
      const project = { id: newId(), owner: sub, ...fields, createdAt: now, updatedAt: now };
      if (!(await store.insert('projects', project))) throw new Error('project id collision');
      return [201, projectView(project)];
    },
    'GET one': async (sub, id) => [200, projectView(await ownProject(id, sub))],
    'PATCH one': async (sub, id, req) => {
      const fields = projectFields(await readJson(req), true);
      const updated = await store.update('projects', id, { ...fields, updatedAt: isoNow() }, { owner: sub });
      if (!updated) throw new HttpError(404, 'not_found');
      return [200, projectView(updated)];
    },
    'DELETE one': async (sub, id) => {
      await ownProject(id, sub);
      await store.remove('projects', id);
      return [204];
    },
  };

  function projects(req, id) {
    const handler = PROJECT_ROUTES[`${req.method} ${id === null ? 'list' : 'one'}`];
    if (!handler) throw new HttpError(404, 'not_found');
    const { sub } = authenticate(req, req.method === 'GET' ? 'projects:read' : 'projects:write');
    return handler(sub, id, req);
  }

  async function route(req, path) {
    const method = req.method;
    if (method === 'GET' && path === '/health') return [200, { ok: true }];
    if (method === 'POST' && path === '/auth/login') return [200, await login(await readJson(req))];
    if (method === 'POST' && path === '/auth/refresh') return [200, await refresh(await readJson(req))];
    if (method === 'POST' && path === '/auth/logout') {
      await logout(await readJson(req));
      return [204];
    }
    if (method === 'GET' && path === '/me') {
      const { sub } = authenticate(req, null);
      const user = await users.get(sub);
      if (!user) throw new HttpError(401, 'invalid_token', { 'www-authenticate': 'Bearer realm="api", error="invalid_token"' });
      return [200, { id: user.id, email: user.email, scopes: user.scopes }];
    }
    const segments = path.split('/').slice(1).map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return null;
      }
    });
    if (segments.includes(null)) throw new HttpError(404, 'not_found');
    if (segments[0] === 'projects' && segments.length <= 2) {
      const id = segments.length === 2 ? segments[1] : null;
      if (id === '') throw new HttpError(404, 'not_found');
      return projects(req, id);
    }
    if (method === 'POST' && segments.length === 4 && segments[0] === 'admin' && segments[1] === 'users' && segments[3] === 'disable' && segments[2]) {
      authenticate(req, 'admin');
      await disableUser(segments[2]);
      return [204];
    }
    throw new HttpError(404, 'not_found');
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const [status, body] = await route(req, req.url.split('?', 1)[0]);
      return send(status, body);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) return send(error.status, { error: error.code }, error.headers);
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      return send(500, { error: 'internal_error' });
    }
  });
}

module.exports = { createServer };
