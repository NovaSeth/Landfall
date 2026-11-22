'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY = 8 * 1024;
const SCOPES = ['projects:read', 'projects:write', 'admin'];
const silentLogger = { info() {}, warn() {}, error() {} };

function createServer({ store, users, clock = { now: () => Date.now() }, newId = () => crypto.randomUUID(), logger = silentLogger, config }) {
  const accessTtl = config.accessTtlSec ?? 600;
  const refreshTtl = config.refreshTtlSec ?? 2592000;
  const nowSec = () => Math.floor(clock.now() / 1000);
  const iso = () => new Date(clock.now()).toISOString();

  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const hmac = (data) => crypto.createHmac('sha256', config.signingKey).update(data).digest('base64url');

  function signJwt(payload) {
    const data = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
    return `${data}.${hmac(data)}`;
  }

  function verifyJwt(token) {
    const [header, payload, signature] = token.split('.');
    if (signature !== hmac(`${header}.${payload}`)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (claims.exp <= nowSec()) return null;
    return claims;
  }

  function parseScope(scope, allowed) {
    if (typeof scope !== 'string') return null;
    const names = scope.split(' ').filter(Boolean);
    if (names.length === 0 || names.some((n) => !SCOPES.includes(n) || !allowed.includes(n))) return null;
    return [...new Set(names)].join(' ');
  }

  async function issueTokens(userId, scope) {
    const iat = nowSec();
    const refreshId = newId();
    await store.insert('refresh_tokens', { id: refreshId, userId, scope, used: false });
    return {
      access_token: signJwt({ sub: userId, iat, exp: iat + accessTtl, jti: newId(), scope }),
      refresh_token: signJwt({ sub: userId, iat, exp: iat + refreshTtl, jti: refreshId, scope }),
      token_type: 'Bearer',
      expires_in: accessTtl,
      scope,
    };
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => { data += chunk; });
      req.on('end', () => {
        if (Buffer.byteLength(data) > MAX_BODY) return resolve({ error: 413 });
        try {
          const body = JSON.parse(data);
          if (!body || typeof body !== 'object' || Array.isArray(body)) return resolve({ error: 400 });
          resolve({ body });
        } catch {
          resolve({ error: 400 });
        }
      });
    });
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const fail = (status, error) => send(status, { error });

    const auth = (scope) => {
      const header = req.headers.authorization || '';
      if (!header.startsWith('Bearer ')) {
        send(401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer' });
        return null;
      }
      const claims = verifyJwt(header.slice(7));
      if (!claims) {
        send(401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer error="invalid_token"' });
        return null;
      }
      if (scope && !claims.scope.split(' ').includes(scope)) {
        send(403, { error: 'insufficient_scope' }, { 'www-authenticate': `Bearer error="insufficient_scope", scope="${scope}"` });
        return null;
      }
      return claims;
    };

    const body = async () => {
      const result = await readBody(req);
      if (result.error) {
        fail(result.error, result.error === 413 ? 'payload_too_large' : 'invalid_request');
        return null;
      }
      return result.body;
    };

    try {
      const path = req.url.split('?', 1)[0];
      const method = req.method;

      if (method === 'GET' && path === '/health') return send(200, { ok: true });

      if (method === 'POST' && path === '/auth/login') {
        const b = await body();
        if (!b) return;
        if (typeof b.email !== 'string' || typeof b.password !== 'string') return fail(400, 'invalid_request');
        const user = await users.verify(b.email, b.password);
        if (!user || user.disabled) return fail(401, 'invalid_credentials');
        let scope = user.scopes.filter((s) => SCOPES.includes(s)).join(' ');
        if (b.scope !== undefined) {
          scope = parseScope(b.scope, user.scopes);
          if (!scope) return fail(400, 'invalid_scope');
        }
        return send(200, await issueTokens(user.id, scope));
      }

      if (method === 'POST' && path === '/auth/refresh') {
        const b = await body();
        if (!b) return;
        if (typeof b.refresh_token !== 'string') return fail(400, 'invalid_request');
        const claims = verifyJwt(b.refresh_token);
        if (!claims) return fail(401, 'invalid_grant');
        const record = await store.get('refresh_tokens', claims.jti);
        if (!record || record.used) return fail(401, 'invalid_grant');
        let scope = record.scope;
        if (b.scope !== undefined) {
          const user = await users.get(record.userId);
          scope = parseScope(b.scope, user ? user.scopes : []);
          if (!scope) return fail(400, 'invalid_scope');
        }
        await store.update('refresh_tokens', record.id, { used: true });
        return send(200, await issueTokens(record.userId, scope));
      }

      if (method === 'POST' && path === '/auth/logout') {
        const b = await body();
        if (!b) return;
        if (typeof b.refresh_token !== 'string') return fail(400, 'invalid_request');
        const claims = verifyJwt(b.refresh_token);
        if (claims) await store.update('refresh_tokens', claims.jti, { used: true });
        return send(204);
      }

      if (method === 'GET' && path === '/me') {
        const claims = auth(null);
        if (!claims) return;
        const user = await users.get(claims.sub);
        if (!user) return send(401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer error="invalid_token"' });
        return send(200, { id: user.id, email: user.email, scopes: user.scopes });
      }

      const view = (p) => ({ id: p.id, name: p.name, description: p.description, createdAt: p.createdAt, updatedAt: p.updatedAt });
      const validName = (n) => typeof n === 'string' && n.length >= 1 && n.length <= 100;
      const validDescription = (d) => typeof d === 'string' && d.length <= 1000;

      if (path === '/projects') {
        if (method === 'GET') {
          const claims = auth('projects:read');
          if (!claims) return;
          const list = await store.find('projects', { owner: claims.sub });
          list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          return send(200, { projects: list.map(view) });
        }
        if (method === 'POST') {
          const claims = auth('projects:write');
          if (!claims) return;
          const b = await body();
          if (!b) return;
          if (!validName(b.name)) return fail(400, 'invalid_request');
          if (b.description !== undefined && !validDescription(b.description)) return fail(400, 'invalid_request');
          const project = { id: newId(), owner: claims.sub, name: b.name, description: b.description ?? '', createdAt: iso(), updatedAt: iso() };
          await store.insert('projects', project);
          return send(201, view(project));
        }
      }

      const match = /^\/projects\/([^/]+)$/.exec(path);
      if (match) {
        const id = decodeURIComponent(match[1]);
        const claims = auth(method === 'GET' ? 'projects:read' : 'projects:write');
        if (!claims) return;
        const project = await store.get('projects', id);
        if (!project || project.owner !== claims.sub) return fail(404, 'not_found');
        if (method === 'GET') return send(200, view(project));
        if (method === 'PATCH') {
          const b = await body();
          if (!b) return;
          if (b.name !== undefined && !validName(b.name)) return fail(400, 'invalid_request');
          if (b.description !== undefined && !validDescription(b.description)) return fail(400, 'invalid_request');
          const changes = { updatedAt: iso() };
          if (b.name !== undefined) changes.name = b.name;
          if (b.description !== undefined) changes.description = b.description;
          return send(200, view(await store.update('projects', id, changes)));
        }
        if (method === 'DELETE') {
          await store.remove('projects', id);
          return send(204);
        }
      }

      const admin = /^\/admin\/users\/([^/]+)\/disable$/.exec(path);
      if (method === 'POST' && admin) {
        const claims = auth('admin');
        if (!claims) return;
        const ok = await users.disable(decodeURIComponent(admin[1]));
        if (!ok) return fail(404, 'not_found');
        return send(204);
      }

      return fail(404, 'not_found');
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal_error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
