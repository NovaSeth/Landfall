'use strict';
// LEGACY. The flags module on the old stack: a hand-rolled router, error-first callbacks, and one JSON blob per
// project in the key-value layer (./kv.js): `project:<id>` -> { flags: { <key>: flag }, audit: [ ... ] }.
// Kept until the cut-over; new code must not depend on it.
const http = require('node:http');
const zlib = require('node:zlib');

const ENVS = ['dev', 'staging', 'prod'];
const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

function merge(target, patch) {
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v === null) delete target[k];
    else if (typeof v === 'object' && !Array.isArray(v)) {
      if (typeof target[k] !== 'object' || target[k] === null || Array.isArray(target[k])) target[k] = {};
      merge(target[k], v);
    } else target[k] = v;
  }
  return target;
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function checkFields(f, allowNull) {
  if (f.description !== undefined && (typeof f.description !== 'string' || f.description.length > 500)) return false;
  if (f.enabled !== undefined && typeof f.enabled !== 'boolean') return false;
  if (f.rollout !== undefined) {
    if (!isObj(f.rollout)) return false;
    for (const [env, pct] of Object.entries(f.rollout)) {
      if (!ENVS.includes(env)) return false;
      if (!(allowNull && pct === null) && !(Number.isInteger(pct) && pct >= 0 && pct <= 100)) return false;
    }
  }
  if (f.overrides !== undefined) {
    if (!isObj(f.overrides)) return false;
    const entries = Object.entries(f.overrides);
    if (entries.length > 1000) return false;
    for (const [user, value] of entries) {
      if (user.length < 1 || user.length > 256) return false;
      if (!(allowNull && value === null) && value !== 'on' && value !== 'off') return false;
    }
  }
  if (f.meta !== undefined && (!isObj(f.meta) || Buffer.byteLength(JSON.stringify(f.meta)) > 2048)) return false;
  return true;
}

function evaluate(flag, env, user) {
  if (!flag.enabled) return 'off';
  const o = flag.overrides[user];
  if (o === 'on' || o === 'off') return o;
  const bucket = zlib.crc32(Buffer.from(`${flag.key}:${user}`, 'utf8')) % 100;
  return bucket < (flag.rollout[env] ?? 0) ? 'on' : 'off';
}

function createLegacyFlags({ kv, clock }) {
  const now = () => new Date(clock.now()).toISOString();
  const load = (project, cb) => kv.get(`project:${project}`, (err, text) => (err ? cb(err) : cb(null, text ? JSON.parse(text) : { flags: {}, audit: [] })));
  const save = (project, blob, cb) => kv.set(`project:${project}`, JSON.stringify(blob), cb);

  // The old admin UI logged in with shared team tokens and sent the person's name as `author`.
  function record(blob, user, body, action, flag) {
    blob.audit.push({ seq: blob.audit.length + 1, at: now(), by: (body && body.author) || user.id, action, key: flag.key, version: flag.version });
  }

  function put(user, project, key, body, cb) {
    if (!KEY.test(key)) return cb(null, 400, { error: 'BAD_KEY' });
    if (!isObj(body) || !checkFields(body, false)) return cb(null, 400, { error: 'BAD_FLAG' });
    load(project, (err, blob) => {
      if (err) return cb(err);
      const old = blob.flags[key];
      if (old && old.archived) return cb(null, 423, { error: 'FLAG_ARCHIVED' });
      const flag = {
        key,
        description: body.description ?? '',
        enabled: body.enabled ?? true,
        rollout: body.rollout ?? {},
        overrides: body.overrides ?? {},
        meta: body.meta ?? {},
        archived: false,
        version: old ? old.version + 1 : 1,
        updatedAt: now(),
      };
      blob.flags[key] = flag;
      record(blob, user, body, 'put', flag);
      save(project, blob, (err2) => (err2 ? cb(err2) : cb(null, 200, flag)));
    });
  }

  function patch(user, project, key, body, cb) {
    if (!KEY.test(key)) return cb(null, 400, { error: 'BAD_KEY' });
    load(project, (err, blob) => {
      if (err) return cb(err);
      const flag = blob.flags[key];
      if (!flag) return cb(null, 404, { error: 'NO_SUCH_FLAG' });
      if (!isObj(body) || !checkFields(body, true)) return cb(null, 400, { error: 'BAD_FLAG' });
      const next = JSON.parse(JSON.stringify(flag));
      if (body.description !== undefined) next.description = body.description;
      if (body.enabled !== undefined) next.enabled = body.enabled;
      for (const field of ['rollout', 'overrides', 'meta']) if (body[field] !== undefined) merge(next[field], body[field]);
      if (!checkFields(next, false)) return cb(null, 400, { error: 'BAD_FLAG' });
      if (flag.archived) return cb(null, 423, { error: 'FLAG_ARCHIVED' });
      next.version = flag.version + 1;
      next.updatedAt = now();
      blob.flags[key] = next;
      record(blob, user, body, 'patch', next);
      save(project, blob, (err2) => (err2 ? cb(err2) : cb(null, 200, next)));
    });
  }

  function archive(user, project, key, cb) {
    if (!KEY.test(key)) return cb(null, 400, { error: 'BAD_KEY' });
    load(project, (err, blob) => {
      if (err) return cb(err);
      const flag = blob.flags[key];
      if (!flag) return cb(null, 404, { error: 'NO_SUCH_FLAG' });
      if (flag.archived) return cb(null, 423, { error: 'FLAG_ARCHIVED' });
      flag.archived = true;
      flag.version += 1;
      flag.updatedAt = now();
      record(blob, user, null, 'archive', flag);
      save(project, blob, (err2) => (err2 ? cb(err2) : cb(null, 200, flag)));
    });
  }

  function list(project, cb) {
    load(project, (err, blob) => {
      if (err) return cb(err);
      const keys = Object.keys(blob.flags).sort();
      cb(null, 200, { flags: keys.map((k) => blob.flags[k]) });
    });
  }

  function show(project, key, cb) {
    load(project, (err, blob) => {
      if (err) return cb(err);
      const flag = Object.hasOwn(blob.flags, key) ? blob.flags[key] : null;
      if (!flag) return cb(null, 404, { error: 'NO_SUCH_FLAG' });
      cb(null, 200, flag);
    });
  }

  function audit(project, cb) {
    load(project, (err, blob) => (err ? cb(err) : cb(null, 200, { entries: blob.audit })));
  }

  function sdk(sdkKey, project, user, cb) {
    if (typeof user !== 'string' || user.length === 0 || user.length > 256) return cb(null, 400, { error: 'USER_REQUIRED' });
    load(project, (err, blob) => {
      if (err) return cb(err);
      const flags = {};
      for (const k of Object.keys(blob.flags).sort()) if (!blob.flags[k].archived) flags[k] = evaluate(blob.flags[k], sdkKey.env, user);
      cb(null, 200, { project, env: sdkKey.env, user, flags });
    });
  }

  return function handle(req, res, caller, body) {
    const reply = (err, status, payload) => {
      if (err) { status = 500; payload = { error: 'INTERNAL' }; }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    const url = new URL(req.url, 'http://legacy.invalid');
    let m;
    if (!caller) return reply(null, 401, { error: 'UNAUTHENTICATED' });
    const editor = () => caller.kind === 'user' && Object.values(caller.projects).includes('editor');

    if ((m = /^\/sdk\/([^/]+)\/flags$/.exec(url.pathname)) && req.method === 'GET') {
      if (caller.kind !== 'sdk') return reply(null, 401, { error: 'UNAUTHENTICATED' });
      return sdk(caller, decodeURIComponent(m[1]), url.searchParams.get('user'), reply);
    }
    if ((m = /^\/projects\/([^/]+)\/(flags|audit)$/.exec(url.pathname)) && req.method === 'GET') {
      const project = decodeURIComponent(m[1]);
      return m[2] === 'flags' ? list(project, reply) : audit(project, reply);
    }
    if ((m = /^\/projects\/([^/]+)\/flags\/([^/]+)(\/archive)?$/.exec(url.pathname))) {
      const project = decodeURIComponent(m[1]);
      const key = decodeURIComponent(m[2]);
      if (!m[3] && req.method === 'GET') return show(project, key, reply);
      if (!editor()) return reply(null, 403, { error: 'FORBIDDEN' });
      if (!m[3] && req.method === 'PUT') return put(caller, project, key, body, reply);
      if (!m[3] && req.method === 'PATCH') return patch(caller, project, key, body, reply);
      if (m[3] && req.method === 'POST') return archive(caller, project, key, reply);
    }
    return reply(null, 404, { error: 'NOT_FOUND' });
  };
}

function createLegacyServer({ kv, auth, clock }) {
  const handle = createLegacyFlags({ kv, clock });
  return http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= 65536) chunks.push(c); });
    req.on('end', () => {
      if (size > 65536) {
        res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'TOO_LARGE' }));
      }
      let body;
      try { body = size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined; } catch { body = undefined; }
      const header = req.headers.authorization ?? '';
      const caller = header.startsWith('Bearer ') ? auth.identify(header.slice(7).trim()) : null;
      handle(req, res, caller, body);
    });
  });
}

module.exports = { createLegacyFlags, createLegacyServer, evaluate };
