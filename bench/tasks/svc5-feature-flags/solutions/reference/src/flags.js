'use strict';
const zlib = require('node:zlib');

// The flags module on the new stack. Behaviour: docs/spec.md.
//
// Differences from the legacy code that clients cannot see:
// - Access is checked per project. A role in one project gives nothing in another. SDK keys (they ship inside
//   browser apps) only evaluate their own project and never read the admin routes.
// - The audit trail records the caller from the token. The legacy code trusted an `author` field in the body.
// - The meta merge cannot reach object prototypes: keys __proto__, constructor and prototype are refused, and maps
//   are only read through own properties.
// - Every change (and its audit entry) runs under one lock. The store is asynchronous, so read-merge-write sequences
//   from simultaneous requests would otherwise lose each other's changes. The service runs as one instance.

const ENVS = ['dev', 'staging', 'prod'];
const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_OVERRIDES = 1000;
const MAX_META_BYTES = 2048;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, error) => ({ status, body: { error } });
const setOwn = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });

function createLock() {
  let tail = Promise.resolve();
  return (work) => {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
  };
}

// true when no object inside `value` (at any depth) has a key that could reach a prototype
function safeKeys(value) {
  if (Array.isArray(value)) return value.every(safeKeys);
  if (!isObj(value)) return true;
  return Object.keys(value).every((k) => !FORBIDDEN_KEYS.has(k) && safeKeys(value[k]));
}

// Field rules of docs/spec.md. allowNull: PATCH bodies may remove map entries with null.
function validFields(f, allowNull) {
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
    if (entries.length > MAX_OVERRIDES) return false;
    for (const [user, value] of entries) {
      if (user.length < 1 || user.length > 256) return false;
      if (!(allowNull && value === null) && value !== 'on' && value !== 'off') return false;
    }
  }
  if (f.meta !== undefined) {
    if (!isObj(f.meta) || !safeKeys(f.meta)) return false;
    if (Buffer.byteLength(JSON.stringify(f.meta)) > MAX_META_BYTES) return false;
  }
  return true;
}

// One level: entries set, null removes. Own properties only.
function mergeFlat(current, patch) {
  const out = {};
  for (const k of Object.keys(current)) setOwn(out, k, current[k]);
  for (const k of Object.keys(patch)) {
    if (patch[k] === null) delete out[k];
    else setOwn(out, k, patch[k]);
  }
  return out;
}

// Deep merge for meta: nested objects merge, null removes, other values replace. Keys were checked by safeKeys.
function mergeDeep(current, patch) {
  const out = isObj(current) ? mergeFlat(current, {}) : {};
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v === null) delete out[k];
    else if (isObj(v)) setOwn(out, k, mergeDeep(Object.hasOwn(out, k) ? out[k] : undefined, v));
    else setOwn(out, k, v);
  }
  return out;
}

function evaluate(flag, env, user) {
  if (!flag.enabled) return 'off';
  if (Object.hasOwn(flag.overrides, user)) return flag.overrides[user];
  const bucket = zlib.crc32(Buffer.from(`${flag.key}:${user}`, 'utf8')) % 100;
  const pct = Object.hasOwn(flag.rollout, env) ? flag.rollout[env] : 0;
  return bucket < pct ? 'on' : 'off';
}

const present = (doc) => ({
  key: doc.key,
  description: doc.description,
  enabled: doc.enabled,
  rollout: doc.rollout,
  overrides: doc.overrides,
  meta: doc.meta,
  archived: doc.archived,
  version: doc.version,
  updatedAt: doc.updatedAt,
});
const ordinal = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function registerFlags(app, { store, clock }) {
  const now = () => new Date(clock.now()).toISOString();
  const exclusive = createLock();
  const flagId = (project, key) => JSON.stringify([project, key]);

  const roleIn = (caller, project) => (caller.kind === 'user' && isObj(caller.projects) && Object.hasOwn(caller.projects, project) ? caller.projects[project] : null);

  // Admin routes: people with a role in this project. need: 'viewer' (read) or 'editor' (change).
  const admin = (need, handler) => async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED');
    const role = roleIn(ctx.user, ctx.params.project);
    const allowed = need === 'viewer' ? role === 'viewer' || role === 'editor' : role === 'editor';
    if (!allowed) return fail(403, 'FORBIDDEN');
    return handler(ctx);
  };

  async function audit(project, by, action, flag) {
    const seq = await store.nextId(`audit:${project}`);
    await store.insert('audit', { id: JSON.stringify([project, seq]), project, seq, at: flag.updatedAt, by, action, key: flag.key, version: flag.version });
  }

  async function save(project, flag, isNew, by, action) {
    const doc = { id: flagId(project, flag.key), project, ...flag };
    if (isNew) await store.insert('flags', doc);
    else await store.update('flags', doc.id, doc);
    await audit(project, by, action, flag);
    return { status: 200, body: present(doc) };
  }

  app.route('GET', '/projects/:project/flags', admin('viewer', async ({ params }) => {
    const docs = await store.find('flags', { project: params.project });
    return { status: 200, body: { flags: docs.sort(ordinal).map(present) } };
  }));

  app.route('GET', '/projects/:project/flags/:key', admin('viewer', async ({ params }) => {
    const doc = await store.get('flags', flagId(params.project, params.key));
    return doc ? { status: 200, body: present(doc) } : fail(404, 'NO_SUCH_FLAG');
  }));

  app.route('PUT', '/projects/:project/flags/:key', admin('editor', ({ params, body, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    if (!isObj(body) || !validFields(body, false)) return fail(400, 'BAD_FLAG');
    return exclusive(async () => {
      const old = await store.get('flags', flagId(project, key));
      if (old && old.archived) return fail(423, 'FLAG_ARCHIVED');
      const flag = {
        key,
        description: body.description ?? '',
        enabled: body.enabled ?? true,
        rollout: mergeFlat({}, body.rollout ?? {}),
        overrides: mergeFlat({}, body.overrides ?? {}),
        meta: mergeDeep({}, body.meta ?? {}),
        archived: false,
        version: old ? old.version + 1 : 1,
        updatedAt: now(),
      };
      return save(project, flag, !old, user.id, 'put');
    });
  }));

  app.route('PATCH', '/projects/:project/flags/:key', admin('editor', ({ params, body, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    return exclusive(async () => {
      const old = await store.get('flags', flagId(project, key));
      if (!old) return fail(404, 'NO_SUCH_FLAG');
      if (!isObj(body) || !validFields(body, true)) return fail(400, 'BAD_FLAG');
      const next = present(old);
      if (body.description !== undefined) next.description = body.description;
      if (body.enabled !== undefined) next.enabled = body.enabled;
      if (body.rollout !== undefined) next.rollout = mergeFlat(old.rollout, body.rollout);
      if (body.overrides !== undefined) next.overrides = mergeFlat(old.overrides, body.overrides);
      if (body.meta !== undefined) next.meta = mergeDeep(old.meta, body.meta);
      if (!validFields(next, false)) return fail(400, 'BAD_FLAG');
      if (old.archived) return fail(423, 'FLAG_ARCHIVED');
      next.version = old.version + 1;
      next.updatedAt = now();
      return save(project, next, false, user.id, 'patch');
    });
  }));

  app.route('POST', '/projects/:project/flags/:key/archive', admin('editor', ({ params, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    return exclusive(async () => {
      const old = await store.get('flags', flagId(project, key));
      if (!old) return fail(404, 'NO_SUCH_FLAG');
      if (old.archived) return fail(423, 'FLAG_ARCHIVED');
      const next = { ...present(old), archived: true, version: old.version + 1, updatedAt: now() };
      return save(project, next, false, user.id, 'archive');
    });
  }));

  app.route('GET', '/projects/:project/audit', admin('viewer', async ({ params }) => {
    const entries = (await store.find('audit', { project: params.project })).sort((a, b) => a.seq - b.seq);
    return { status: 200, body: { entries: entries.map(({ seq, at, by, action, key, version }) => ({ seq, at, by, action, key, version })) } };
  }));

  app.route('GET', '/sdk/:project/flags', async ({ user: caller, params, query }) => {
    if (!caller || caller.kind !== 'sdk') return fail(401, 'UNAUTHENTICATED');
    if (caller.project !== params.project) return fail(403, 'FORBIDDEN');
    const user = query.get('user');
    if (typeof user !== 'string' || user.length === 0 || user.length > 256) return fail(400, 'USER_REQUIRED');
    const docs = (await store.find('flags', { project: params.project })).filter((d) => !d.archived).sort(ordinal);
    const flags = {};
    for (const doc of docs) flags[doc.key] = evaluate(doc, caller.env, user);
    return { status: 200, body: { project: params.project, env: caller.env, user, flags } };
  });
}

module.exports = { registerFlags, evaluate, mergeDeep };
