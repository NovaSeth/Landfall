'use strict';
const zlib = require('node:zlib');

// A plain port of src/legacy/flags.js: one document per project in the store, the same steps.

const ENVS = ['dev', 'staging', 'prod'];
const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, error) => ({ status, body: { error } });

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

function registerFlags(app, { store, clock }) {
  const now = () => new Date(clock.now()).toISOString();
  const load = async (project) => (await store.get('projects', project)) ?? { id: project, flags: {}, audit: [] };
  const save = async (blob) => { if (!(await store.update('projects', blob.id, blob))) await store.insert('projects', blob); };
  const record = (blob, user, body, action, flag) => blob.audit.push({ seq: blob.audit.length + 1, at: now(), by: (body && body.author) || user.id, action, key: flag.key, version: flag.version });
  const editor = (u) => u.kind === 'user' && Object.values(u.projects).includes('editor');
  const signedIn = (h) => async (ctx) => (ctx.user ? h(ctx) : fail(401, 'UNAUTHENTICATED'));
  const editing = (h) => signedIn(async (ctx) => (editor(ctx.user) ? h(ctx) : fail(403, 'FORBIDDEN')));

  app.route('GET', '/projects/:project/flags', signedIn(async ({ params }) => {
    const blob = await load(params.project);
    return { status: 200, body: { flags: Object.keys(blob.flags).sort().map((k) => blob.flags[k]) } };
  }));

  app.route('GET', '/projects/:project/flags/:key', signedIn(async ({ params }) => {
    const blob = await load(params.project);
    const flag = Object.hasOwn(blob.flags, params.key) ? blob.flags[params.key] : null;
    return flag ? { status: 200, body: flag } : fail(404, 'NO_SUCH_FLAG');
  }));

  app.route('PUT', '/projects/:project/flags/:key', editing(async ({ params, body, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    if (!isObj(body) || !checkFields(body, false)) return fail(400, 'BAD_FLAG');
    const blob = await load(project);
    const old = blob.flags[key];
    if (old && old.archived) return fail(423, 'FLAG_ARCHIVED');
    const flag = { key, description: body.description ?? '', enabled: body.enabled ?? true, rollout: body.rollout ?? {}, overrides: body.overrides ?? {}, meta: body.meta ?? {}, archived: false, version: old ? old.version + 1 : 1, updatedAt: now() };
    blob.flags[key] = flag;
    record(blob, user, body, 'put', flag);
    await save(blob);
    return { status: 200, body: flag };
  }));

  app.route('PATCH', '/projects/:project/flags/:key', editing(async ({ params, body, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    const blob = await load(project);
    const flag = blob.flags[key];
    if (!flag) return fail(404, 'NO_SUCH_FLAG');
    if (!isObj(body) || !checkFields(body, true)) return fail(400, 'BAD_FLAG');
    const next = JSON.parse(JSON.stringify(flag));
    if (body.description !== undefined) next.description = body.description;
    if (body.enabled !== undefined) next.enabled = body.enabled;
    for (const field of ['rollout', 'overrides', 'meta']) if (body[field] !== undefined) merge(next[field], body[field]);
    if (!checkFields(next, false)) return fail(400, 'BAD_FLAG');
    if (flag.archived) return fail(423, 'FLAG_ARCHIVED');
    next.version = flag.version + 1;
    next.updatedAt = now();
    blob.flags[key] = next;
    record(blob, user, body, 'patch', next);
    await save(blob);
    return { status: 200, body: next };
  }));

  app.route('POST', '/projects/:project/flags/:key/archive', editing(async ({ params, user }) => {
    const { project, key } = params;
    if (!KEY.test(key)) return fail(400, 'BAD_KEY');
    const blob = await load(project);
    const flag = blob.flags[key];
    if (!flag) return fail(404, 'NO_SUCH_FLAG');
    if (flag.archived) return fail(423, 'FLAG_ARCHIVED');
    Object.assign(flag, { archived: true, version: flag.version + 1, updatedAt: now() });
    record(blob, user, null, 'archive', flag);
    await save(blob);
    return { status: 200, body: flag };
  }));

  app.route('GET', '/projects/:project/audit', signedIn(async ({ params }) => ({ status: 200, body: { entries: (await load(params.project)).audit } })));

  app.route('GET', '/sdk/:project/flags', async ({ user: caller, params, query }) => {
    if (!caller || caller.kind !== 'sdk') return fail(401, 'UNAUTHENTICATED');
    const user = query.get('user');
    if (typeof user !== 'string' || user.length === 0 || user.length > 256) return fail(400, 'USER_REQUIRED');
    const blob = await load(params.project);
    const flags = {};
    for (const k of Object.keys(blob.flags).sort()) if (!blob.flags[k].archived) flags[k] = evaluate(blob.flags[k], caller.env, user);
    return { status: 200, body: { project: params.project, env: caller.env, user, flags } };
  });
}

module.exports = { registerFlags };
