'use strict';
// Preference documents on the new router and file store: the port of src/legacy/prefs.js. The behaviour in
// docs/spec.md is kept as it is (the empty document for an unknown namespace, updatedAt in seconds, weak ETags,
// sorting by UTF-16 code units, 204 for deleting nothing). What the old table gave us by accident is done on purpose:
//   - user ids and namespaces are opaque strings, so they never become parts of a path: a key is
//     prefs/<sha256(user id)>/<sha256(namespace)>.json, and the names themselves are kept inside the value. No name can
//     reach another user's documents or another module's files, and no name runs into file-name limits;
//   - the merge builds new objects and treats every key, "__proto__" included, as plain data;
//   - writes to one document are serialised (the old table was synchronous, the file store is not);
//   - file-store errors, which name files on the server, are left to the router, which logs them and answers with a
//     generic 500.
const crypto = require('node:crypto');

const MAX_DOC_BYTES = 16 * 1024;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
const etag = (version) => `W/"${version}"`;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const digest = (text) => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');

function validNamespace(ns) {
  if (typeof ns !== 'string' || CONTROL.test(ns)) return false;
  const length = [...ns].length;
  return length >= 1 && length <= 64;
}

const define = (target, key, value) => Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
const own = (obj, key) => (Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined);

// The PATCH rules of the spec, without touching either input: null deletes, objects merge, anything else replaces.
function merge(base, patch) {
  const out = {};
  for (const key of Object.keys(base)) define(out, key, base[key]);
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    const old = own(out, key);
    if (value === null) delete out[key];
    else if (isObject(value) && isObject(old)) define(out, key, merge(old, value));
    else define(out, key, value);
  }
  return out;
}

function createLocks() {
  const tails = new Map();
  return async function withLock(key, work) {
    const previous = tails.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => mine);
    tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

function registerPrefs(router, { files, clock }) {
  const withLock = createLocks();
  const userPrefix = (userId) => `prefs/${digest(userId)}/`;
  const keyOf = (userId, namespace) => `${userPrefix(userId)}${digest(namespace)}.json`;
  const nowSeconds = () => Math.floor(clock.now() / 1000);

  const empty = (namespace) => ({ namespace, version: 0, updatedAt: null, data: {} });
  const view = (doc) => ({ namespace: doc.namespace, version: doc.version, updatedAt: doc.updatedAt, data: doc.data });

  async function load(userId, namespace) {
    const doc = await files.get(keyOf(userId, namespace));
    // A digest collision is not going to happen, but a value is only ever taken for the exact names it was stored for.
    return doc && doc.user === userId && doc.namespace === namespace ? doc : null;
  }

  async function showOne(userId, namespace) {
    if (!validNamespace(namespace)) return fail(400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');
    const doc = (await load(userId, namespace)) ?? empty(namespace);
    return { status: 200, headers: { etag: etag(doc.version) }, body: view(doc) };
  }

  async function showAll(userId) {
    const keys = await files.list(userPrefix(userId));
    const docs = [];
    for (const key of keys) {
      const doc = await files.get(key);
      if (doc && doc.user === userId) docs.push({ namespace: doc.namespace, version: doc.version, updatedAt: doc.updatedAt });
    }
    docs.sort((a, b) => (a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 : 0));
    return { status: 200, body: { namespaces: docs } };
  }

  // PUT, PATCH and DELETE: under the document's lock, check If-Match against the current version, then write.
  function write(kind) {
    return async (ctx) => {
      if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      const userId = ctx.user.id;
      const namespace = ctx.params.namespace;
      if (!validNamespace(namespace)) return fail(400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');
      if (kind !== 'DELETE' && !isObject(ctx.body)) return fail(400, 'BAD_INPUT', 'the body must be a JSON object');
      const ifMatch = ctx.headers['if-match'];

      return withLock(keyOf(userId, namespace), async () => {
        const current = (await load(userId, namespace)) ?? empty(namespace);
        if (ifMatch !== undefined && ifMatch !== etag(current.version)) return fail(412, 'VERSION_MISMATCH', 'the document has changed');
        if (kind === 'DELETE') {
          await files.delete(keyOf(userId, namespace));
          return { status: 204 };
        }
        const data = kind === 'PUT' ? merge({}, ctx.body) : merge(current.data, ctx.body);
        if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_DOC_BYTES) return fail(413, 'DOCUMENT_TOO_LARGE', 'a document holds at most 16 KiB of JSON');
        const next = { user: userId, namespace, version: current.version + 1, updatedAt: nowSeconds(), data };
        await files.put(keyOf(userId, namespace), next);
        return { status: 200, headers: { etag: etag(next.version) }, body: view(next) };
      });
    };
  }

  router.get('/prefs', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    return showAll(ctx.user.id);
  });

  router.get('/prefs/:namespace', async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    return showOne(ctx.user.id, ctx.params.namespace);
  });

  router.put('/prefs/:namespace', write('PUT'));
  router.patch('/prefs/:namespace', write('PATCH'));
  router.delete('/prefs/:namespace', write('DELETE'));

  const staffOnly = (handler) => async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED', 'sign in first');
    if (ctx.user.admin !== true) return fail(403, 'FORBIDDEN', 'support staff only');
    return handler(ctx);
  };
  router.get('/users/:userId/prefs', staffOnly((ctx) => showAll(ctx.params.userId)));
  router.get('/users/:userId/prefs/:namespace', staffOnly((ctx) => showOne(ctx.params.userId, ctx.params.namespace)));
}

module.exports = { registerPrefs, merge, validNamespace };
