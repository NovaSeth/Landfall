'use strict';
// LEGACY. The preferences module as it ran on the old stack: hand-rolled routing on node:http and the callback
// table in ./table.js. It is being replaced by src/prefs.js on the new router and src/file-store.js; delete after
// the switch.
//
//   const handle = legacyPrefs({ table, clock });
//   http.createServer((req, res) => handle(req, res, userFromToken(req), () => notFound(res)));

const MAX_DOC_BYTES = 16 * 1024;

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers));
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const fail = (res, status, code, message) => send(res, status, { error: { code, message } });

function readJson(req, cb) {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (!raw) return cb(null, undefined);
    try { cb(null, JSON.parse(raw)); } catch (e) { cb(e); }
  });
}

function validNamespace(ns) {
  const chars = [...ns];
  return chars.length >= 1 && chars.length <= 64 && !/[\u0000-\u001f\u007f-\u009f]/.test(ns);
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// PATCH semantics: objects merge key by key, null deletes a key, anything else replaces.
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

module.exports = function legacyPrefs({ table, clock }) {
  const nowSeconds = () => Math.floor(clock.now() / 1000);

  function showOne(res, user, namespace) {
    table.select(user, namespace, (err, row) => {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      const doc = row ? view(row) : empty(namespace);
      return send(res, 200, doc, { etag: etag(doc.version) });
    });
  }
  function showAll(res, user) {
    table.selectAll(user, (err, rows) => {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      return send(res, 200, { namespaces: rows.map(summary).sort((a, b) => (a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 : 0)) });
    });
  }

  return function handle(req, res, user, next) {
    const path = req.url.split('?')[0];
    let m;

    if (req.method === 'GET' && path === '/prefs') {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      return showAll(res, user.id);
    }

    if ((m = /^\/prefs\/([^/]+)$/.exec(path))) {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      let namespace;
      try { namespace = decodeURIComponent(m[1]); } catch { return fail(res, 400, 'BAD_INPUT', 'bad namespace'); }
      if (!validNamespace(namespace)) return fail(res, 400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');

      if (req.method === 'GET') return showOne(res, user.id, namespace);

      const ifMatch = req.headers['if-match'];
      const write = (body) => table.select(user.id, namespace, (err, row) => {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        const current = row || Object.assign(empty(namespace), { user: user.id });
        if (ifMatch !== undefined && ifMatch !== etag(current.version)) return fail(res, 412, 'VERSION_MISMATCH', `the document is at ${etag(current.version)}`);
        if (req.method === 'DELETE') {
          return table.remove(user.id, namespace, (err2) => {
            if (err2) return fail(res, 500, 'INTERNAL', err2.message);
            return send(res, 204);
          });
        }
        const data = req.method === 'PUT' ? body : merge(current.data, body);
        if (Buffer.byteLength(JSON.stringify(data)) > MAX_DOC_BYTES) return fail(res, 413, 'DOCUMENT_TOO_LARGE', 'a document holds at most 16 KiB of JSON');
        const next = { user: user.id, namespace, version: current.version + 1, updatedAt: nowSeconds(), data };
        return table.upsert(next, (err2) => {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          return send(res, 200, view(next), { etag: etag(next.version) });
        });
      });

      if (req.method === 'DELETE') return write();
      if (req.method === 'PUT' || req.method === 'PATCH') {
        return readJson(req, (err, body) => {
          if (err || !isObject(body)) return fail(res, 400, 'BAD_INPUT', 'the body must be a JSON object');
          return write(body);
        });
      }
    }

    if (req.method === 'GET' && (m = /^\/users\/([^/]+)\/prefs(?:\/([^/]+))?$/.exec(path))) {
      if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
      if (!user.admin) return fail(res, 403, 'FORBIDDEN', 'support staff only');
      const target = decodeURIComponent(m[1]);
      if (m[2] === undefined) return showAll(res, target);
      const namespace = decodeURIComponent(m[2]);
      if (!validNamespace(namespace)) return fail(res, 400, 'BAD_INPUT', 'a namespace is 1 to 64 characters without control characters');
      return showOne(res, target, namespace);
    }

    return next();
  };
};
