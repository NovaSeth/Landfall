'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { principalsOf, effective, atLeast, Unavailable, PERMISSIONS, KINDS } = require('./access.js');

const MAX_BODY_BYTES = 64 * 1024;
const MAX_DOC_BODY = 20000;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// A trimmed string of 1..max characters, or null.
function text(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
}
const isIdpId = (id) => typeof id === 'string' && id.length >= 1 && id.length <= 200;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const byKey = (...keys) => (a, b) => {
  for (const key of keys) if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  return 0;
};

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, directory, clock, newId, logger.
function createServer({ store, directory, clock = { now: () => Date.now() }, newId = () => crypto.randomUUID(), logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();
  const memberId = (group, kind, id) => JSON.stringify([group, kind, id]);
  const grantId = (doc, kind, id) => JSON.stringify([doc, kind, id]);
  const nameId = (tenant, name) => JSON.stringify([tenant, name]);
  const principals = (user) => principalsOf({ store, directory }, user);

  // ---- groups ----

  async function tenantGroup(user, id) {
    const group = await store.get('groups', id);
    return group && group.tenant === user.tenant ? group : fail(404, 'group not found');
  }

  async function groupView(group) {
    const members = await store.list('members', { group: group.id });
    return { id: group.id, name: group.name, members: members.map((m) => ({ kind: m.kind, id: m.member })) };
  }

  // A member or grant subject must be an object of the caller's own tenant: a user or group of another tenant is
  // answered exactly like one that does not exist.
  async function checkSubject(user, kind, id) {
    if (!KINDS.has(kind)) fail(400, 'kind must be user, group or idp');
    if (kind === 'idp') return isIdpId(id) || fail(400, 'invalid IdP group id');
    if (typeof id !== 'string' || id.length === 0) fail(400, 'invalid id');
    if (kind === 'user') {
      const found = directory.user(id);
      if (!found || found.tenant !== user.tenant) fail(404, 'user not found');
    } else {
      await tenantGroup(user, id);
    }
    return true;
  }

  // Names are unique per tenant: a name record whose id is the (tenant, name) pair is inserted atomically.
  async function claimName(tenant, name, groupId) {
    if (!(await store.insert('groupNames', { id: nameId(tenant, name), group: groupId }))) fail(409, 'a group with this name exists');
  }

  async function groups(req, user, [id, sub, kind, member]) {
    if (!user.admin) fail(403, 'only tenant admins manage groups');
    if (id === undefined) {
      if (req.method === 'GET') {
        const all = await store.list('groups', { tenant: user.tenant });
        return [200, { groups: all.map((g) => ({ id: g.id, name: g.name })).sort(byKey('name', 'id')) }];
      }
      if (req.method !== 'POST') fail(405, 'method not allowed');
      const body = await readJson(req);
      const name = text(isObject(body) ? body.name : undefined, 100) ?? fail(400, 'name must be 1 to 100 characters');
      const group = { id: newId(), tenant: user.tenant, name, createdAt: now() };
      await claimName(user.tenant, name, group.id);
      await store.insert('groups', group);
      return [201, await groupView(group)];
    }
    const group = await tenantGroup(user, id);
    if (sub === undefined) {
      if (req.method === 'GET') return [200, await groupView(group)];
      if (req.method === 'PATCH') {
        const body = await readJson(req);
        const name = text(isObject(body) ? body.name : undefined, 100) ?? fail(400, 'name must be 1 to 100 characters');
        if (name !== group.name) {
          await claimName(user.tenant, name, group.id);
          await store.remove('groupNames', nameId(user.tenant, group.name));
        }
        return [200, await groupView(await store.update('groups', group.id, { name }))];
      }
      if (req.method === 'DELETE') {
        await store.remove('groups', group.id);
        await store.remove('groupNames', nameId(user.tenant, group.name));
        const edges = [...await store.list('members', { group: group.id }), ...await store.list('members', { kind: 'group', member: group.id })];
        const grants = await store.list('grants', { kind: 'group', subject: group.id });
        await Promise.all([...edges.map((e) => store.remove('members', e.id)), ...grants.map((g) => store.remove('grants', g.id))]);
        logger.info('group deleted', { user: user.id, tenant: user.tenant, group: group.id });
        return [204];
      }
      fail(405, 'method not allowed');
    }
    if (sub !== 'members' || kind === undefined || member === undefined) fail(404, 'not found');
    if (req.method === 'PUT') {
      await checkSubject(user, kind, member);
      // One record per membership edge: concurrent additions never overwrite each other.
      await store.insert('members', { id: memberId(group.id, kind, member), tenant: user.tenant, group: group.id, kind, member });
      return [204];
    }
    if (req.method === 'DELETE') {
      if (!KINDS.has(kind)) fail(400, 'kind must be user, group or idp');
      await store.remove('members', memberId(group.id, kind, member));
      return [204];
    }
    fail(405, 'method not allowed');
  }

  // ---- documents ----

  const docView = (doc) => ({ id: doc.id, title: doc.title, body: doc.body, createdBy: doc.createdBy, createdAt: doc.createdAt, updatedAt: doc.updatedAt });
  const grantView = (g) => ({ subject: { kind: g.kind, id: g.subject }, permission: g.permission });

  // Loads a document the caller needs `needed` on. Every refusal is logged with who asked for what, never the content.
  async function openDoc(user, id, needed, action) {
    const doc = await store.get('docs', id);
    const permission = doc && doc.tenant === user.tenant ? effective(await store.list('grants', { doc: id }), await principals(user)) : 'none';
    if (permission === 'none' || !atLeast(permission, needed)) {
      logger.warn('document access denied', { user: user.id, tenant: user.tenant, doc: id, action, needed, permission });
      fail(permission === 'none' ? 404 : 403, permission === 'none' ? 'document not found' : `${needed} permission needed`);
    }
    return { doc, permission };
  }

  function docFields(body, { partial }) {
    if (!isObject(body)) fail(400, 'body must be a JSON object');
    const changes = {};
    if (body.title !== undefined || !partial) changes.title = text(body.title, 200) ?? fail(400, 'title must be 1 to 200 characters');
    if (body.body !== undefined) {
      if (typeof body.body !== 'string' || body.body.length > MAX_DOC_BODY) fail(400, `body must be a string of at most ${MAX_DOC_BODY} characters`);
      changes.body = body.body;
    }
    if (partial && Object.keys(changes).length === 0) fail(400, 'title or body is required');
    return changes; // only the fields a client may set: anything else in the request is ignored
  }

  async function putGrant(user, doc, kind, subject, permission) {
    const record = { id: grantId(doc.id, kind, subject), tenant: doc.tenant, doc: doc.id, kind, subject, permission };
    if (!(await store.insert('grants', record))) await store.update('grants', record.id, { permission });
    return grantView(record);
  }

  async function docs(req, user, [id, sub, kind, subjectId]) {
    if (id === undefined) {
      if (req.method === 'GET') {
        const [all, grants, who] = await Promise.all([store.list('docs', { tenant: user.tenant }), store.list('grants', { tenant: user.tenant }), principals(user)]);
        const byDoc = new Map();
        for (const g of grants) {
          if (!byDoc.has(g.doc)) byDoc.set(g.doc, []);
          byDoc.get(g.doc).push(g);
        }
        const visible = all.map((d) => ({ id: d.id, title: d.title, permission: effective(byDoc.get(d.id) ?? [], who) })).filter((d) => d.permission !== 'none');
        return [200, { docs: visible.sort(byKey('title', 'id')) }];
      }
      if (req.method !== 'POST') fail(405, 'method not allowed');
      const fields = docFields(await readJson(req), { partial: false });
      const at = now();
      const doc = { id: newId(), tenant: user.tenant, title: fields.title, body: fields.body ?? '', createdBy: user.id, createdAt: at, updatedAt: at };
      await store.insert('docs', doc);
      await putGrant(user, doc, 'user', user.id, 'manage');
      return [201, docView(doc)];
    }
    if (sub === undefined) {
      if (req.method === 'GET') {
        const { doc, permission } = await openDoc(user, id, 'view', 'read');
        return [200, { ...docView(doc), permission }];
      }
      if (req.method === 'PATCH') {
        const { doc } = await openDoc(user, id, 'edit', 'edit');
        const changes = docFields(await readJson(req), { partial: true });
        return [200, docView(await store.update('docs', doc.id, { ...changes, updatedAt: now() }))];
      }
      if (req.method === 'DELETE') {
        const { doc } = await openDoc(user, id, 'manage', 'delete');
        await store.remove('docs', doc.id);
        const grants = await store.list('grants', { doc: doc.id });
        await Promise.all(grants.map((g) => store.remove('grants', g.id)));
        return [204];
      }
      fail(405, 'method not allowed');
    }
    if (sub !== 'grants') fail(404, 'not found');
    if (kind === undefined) {
      if (req.method === 'GET') {
        const { doc } = await openDoc(user, id, 'manage', 'list grants');
        return [200, { grants: (await store.list('grants', { doc: doc.id })).map(grantView) }];
      }
      if (req.method !== 'PUT') fail(405, 'method not allowed');
      const { doc } = await openDoc(user, id, 'manage', 'grant');
      const body = await readJson(req);
      if (!isObject(body) || !isObject(body.subject)) fail(400, 'subject is required');
      if (!PERMISSIONS.has(body.permission)) fail(400, 'permission must be view, edit, manage or deny');
      await checkSubject(user, body.subject.kind, body.subject.id);
      const grant = await putGrant(user, doc, body.subject.kind, body.subject.id, body.permission);
      logger.info('grant set', { user: user.id, tenant: user.tenant, doc: doc.id, subject: grant.subject, permission: grant.permission });
      return [200, grant];
    }
    if (subjectId === undefined || req.method !== 'DELETE') fail(req.method === 'DELETE' ? 404 : 405, 'not found');
    const { doc } = await openDoc(user, id, 'manage', 'revoke');
    if (!KINDS.has(kind)) fail(400, 'kind must be user, group or idp');
    await store.remove('grants', grantId(doc.id, kind, subjectId));
    return [204];
  }

  // ---- access check ----

  async function access(req, user, url) {
    if (req.method !== 'GET') fail(405, 'method not allowed');
    if (!user.admin) fail(403, 'only tenant admins use the access check');
    const userId = url.searchParams.get('user');
    const docId = url.searchParams.get('doc');
    if (!userId || !docId) fail(400, 'user and doc are required');
    const target = directory.user(userId);
    if (!target || target.tenant !== user.tenant) fail(404, 'user not found');
    const doc = await store.get('docs', docId);
    if (!doc || doc.tenant !== user.tenant) fail(404, 'document not found');
    const permission = effective(await store.list('grants', { doc: doc.id }), await principals(target));
    return [200, { user: target.id, doc: doc.id, permission }];
  }

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (status === 204) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? directory.userFor(header.slice(7)) : null;
      if (!user) return send(401, { error: 'sign in with an API key' });

      let parts;
      try {
        parts = url.pathname.split('/').slice(1).map(decodeURIComponent);
      } catch {
        return send(400, { error: 'malformed path' });
      }
      if (parts.length > 5 || parts.slice(1).some((p) => p === '')) return send(404, { error: 'not found' });
      const [root, ...rest] = parts;
      let result;
      if (root === 'groups') result = await groups(req, user, rest);
      else if (root === 'docs') result = await docs(req, user, rest);
      else if (root === 'access' && rest.length === 0) result = await access(req, user, url);
      else fail(404, 'not found');
      return send(...result);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      if (error instanceof Unavailable) {
        logger.error('identity provider unavailable, request refused', { method: req.method, path: req.url, error: error.message });
        return send(503, { error: 'identity provider unavailable, try again later' });
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
