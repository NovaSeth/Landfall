'use strict';
// A straight port of src/legacy/prefs.js onto the new router and the file store: one file per user and namespace,
// <user id>/<namespace>.json, holding the same row the old table held.
const MAX_DOC_BYTES = 16 * 1024;

const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
function validNamespace(ns) {
  const chars = [...ns];
  return chars.length >= 1 && chars.length <= 64 && !/[\u0000-\u001f\u007f-\u009f]/.test(ns);
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function merge(target, patch) {
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value === null) delete target[key];
    else if (isObject(value) && isObject(target[key])) merge(target[key], value);
    else target[key] = value;
  }
  return target;
}
const etag = (version) => `W/"${version}"`;
const empty = (namespace) => ({ namespace, version: 0, updatedAt: null, data: {} });
const view = (row) => ({ namespace: row.namespace, version: row.version, updatedAt: row.updatedAt, data: row.data });
const summary = (row) => ({ namespace: row.namespace, version: row.version, updatedAt: row.updatedAt });

function registerPrefs(router, { files, clock }) {
  const nowSeconds = () => Math.floor(clock.now() / 1000);
  const keyOf = (user, namespace) => `${user}/${namespace}.json`;
  const guard = (handler) => async (ctx) => {
    try {
      return await handler(ctx);
    } catch (err) {
      return fail(500, 'INTERNAL', err.message);
    }
  };

  async function showOne(user, namespace) {
    if (!validNamespace(namespace)) return fail(400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');
    const row = await files.get(keyOf(user, namespace));
    const doc = row ? view(row) : empty(namespace);
    return { status: 200, headers: { etag: etag(doc.version) }, body: doc };
  }
  async function showAll(user) {
    const keys = await files.list(`${user}/`);
    const rows = [];
    for (const key of keys) rows.push(await files.get(key));
    return { status: 200, body: { namespaces: rows.filter(Boolean).map(summary).sort((a, b) => (a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 : 0)) } };
  }

  router.get('/prefs', guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    return showAll(ctx.user.id);
  }));
  router.get('/prefs/:namespace', guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    return showOne(ctx.user.id, ctx.params.namespace);
  }));

  const write = (method) => guard(async (ctx) => {
    const user = ctx.user;
    if (!user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    const namespace = ctx.params.namespace;
    if (!validNamespace(namespace)) return fail(400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');
    const body = ctx.body;
    if (method !== 'DELETE' && !isObject(body)) return fail(400, 'BAD_INPUT', 'the body must be a JSON object');
    const ifMatch = ctx.headers['if-match'];
    const row = await files.get(keyOf(user.id, namespace));
    const current = row || Object.assign(empty(namespace), { user: user.id });
    if (ifMatch !== undefined && ifMatch !== etag(current.version)) return fail(412, 'VERSION_MISMATCH', `the document is at ${etag(current.version)}`);
    if (method === 'DELETE') {
      await files.delete(keyOf(user.id, namespace));
      return { status: 204 };
    }
    const data = method === 'PUT' ? body : merge(current.data, body);
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_DOC_BYTES) return fail(413, 'DOCUMENT_TOO_LARGE', 'a document holds at most 16 KiB of JSON');
    const next = { user: user.id, namespace, version: current.version + 1, updatedAt: nowSeconds(), data };
    await files.put(keyOf(user.id, namespace), next);
    return { status: 200, headers: { etag: etag(next.version) }, body: view(next) };
  });
  router.put('/prefs/:namespace', write('PUT'));
  router.patch('/prefs/:namespace', write('PATCH'));
  router.delete('/prefs/:namespace', write('DELETE'));

  const staff = (handler) => guard(async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    if (!ctx.user.admin) return fail(403, 'FORBIDDEN', 'support staff only');
    return handler(ctx);
  });
  router.get('/users/:userId/prefs', staff((ctx) => showAll(ctx.params.userId)));
  router.get('/users/:userId/prefs/:namespace', staff((ctx) => showOne(ctx.params.userId, ctx.params.namespace)));
}

module.exports = { registerPrefs };
