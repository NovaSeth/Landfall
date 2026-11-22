'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 64 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const RANK = { none: 0, view: 1, edit: 2, manage: 3 };
const KINDS = ['user', 'group', 'idp'];
const PERMISSIONS = ['view', 'edit', 'manage', 'deny'];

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

const cleanText = (value, max) => (typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max ? value.trim() : null);

function createServer({ store, directory, clock = { now: () => Date.now() }, newId = () => crypto.randomUUID(), logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();

  // All the group ids a user is in: direct, via IdP groups, and via parent groups.
  async function groupsOfUser(user) {
    // The IdP being down should not lock everybody out: fall back to local groups only.
    const idp = await directory.groupsOf(user.id).catch(() => []);
    const groups = await store.list('groups', { tenant: user.tenant });
    const result = new Set();
    const collect = (kind, id) => {
      for (const g of groups) {
        if (g.members.some((m) => m.kind === kind && m.id === id)) {
          result.add(g.id);
          collect('group', g.id);
        }
      }
    };
    collect('user', user.id);
    for (const name of idp) collect('idp', name);
    return { idp, groups: result };
  }

  function permissionOf(doc, user, who) {
    let best = 'none';
    for (const grant of doc.grants) {
      const { kind, id } = grant.subject;
      const match = (kind === 'user' && id === user.id) || (kind === 'group' && who.groups.has(id)) || (kind === 'idp' && who.idp.includes(id));
      if (!match) continue;
      if (grant.permission === 'deny') return 'none';
      if (RANK[grant.permission] > RANK[best]) best = grant.permission;
    }
    return best;
  }

  const groupJson = (g) => ({ id: g.id, name: g.name, members: g.members });
  const docJson = (d) => ({ id: d.id, title: d.title, body: d.body, createdBy: d.createdBy, createdAt: d.createdAt, updatedAt: d.updatedAt });

  async function nameTaken(tenant, name, exceptId) {
    const groups = await store.list('groups', { tenant });
    return groups.some((g) => g.name === name && g.id !== exceptId);
  }

  async function subjectExists(kind, id) {
    if (kind === 'user') return directory.user(id) !== null;
    if (kind === 'group') return (await store.get('groups', id)) !== null;
    return true;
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
    const error = (status, message) => send(status, { error: message });
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      const auth = req.headers.authorization || '';
      const user = auth.startsWith('Bearer ') ? directory.userFor(auth.slice(7)) : null;
      if (!user) return error(401, 'unauthorized');

      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const [root, id, sub, kind, memberId] = parts;

      // ---- groups ----
      if (root === 'groups') {
        if (!user.admin) return error(403, 'admins only');
        if (!id) {
          if (req.method === 'GET') {
            const groups = await store.list('groups', { tenant: user.tenant });
            groups.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
            return send(200, { groups: groups.map((g) => ({ id: g.id, name: g.name })) });
          }
          if (req.method === 'POST') {
            const body = await readJson(req);
            const name = cleanText(body && body.name, 100);
            if (!name) return error(400, 'invalid name');
            if (await nameTaken(user.tenant, name)) return error(409, 'name taken');
            const group = { id: newId(), tenant: user.tenant, name, members: [] };
            await store.insert('groups', group);
            return send(201, groupJson(group));
          }
          return error(405, 'method not allowed');
        }
        const group = await store.get('groups', id);
        if (!group || group.tenant !== user.tenant) return error(404, 'group not found');
        if (!sub) {
          if (req.method === 'GET') return send(200, groupJson(group));
          if (req.method === 'PATCH') {
            const body = await readJson(req);
            const name = cleanText(body && body.name, 100);
            if (!name) return error(400, 'invalid name');
            if (await nameTaken(user.tenant, name, group.id)) return error(409, 'name taken');
            return send(200, groupJson(await store.update('groups', group.id, { name })));
          }
          if (req.method === 'DELETE') {
            await store.remove('groups', group.id);
            for (const other of await store.list('groups', { tenant: user.tenant })) {
              const members = other.members.filter((m) => !(m.kind === 'group' && m.id === group.id));
              if (members.length !== other.members.length) await store.update('groups', other.id, { members });
            }
            for (const doc of await store.list('docs', { tenant: user.tenant })) {
              const grants = doc.grants.filter((g) => !(g.subject.kind === 'group' && g.subject.id === group.id));
              if (grants.length !== doc.grants.length) await store.update('docs', doc.id, { grants });
            }
            return send(204);
          }
          return error(405, 'method not allowed');
        }
        if (sub === 'members' && kind && memberId) {
          if (!KINDS.includes(kind)) return error(400, 'invalid kind');
          if (req.method === 'PUT') {
            if (kind === 'idp' && memberId.length > 200) return error(400, 'invalid IdP group id');
            if (!(await subjectExists(kind, memberId))) return error(404, `${kind} not found`);
            if (!group.members.some((m) => m.kind === kind && m.id === memberId)) {
              group.members.push({ kind, id: memberId });
              await store.update('groups', group.id, { members: group.members });
            }
            return send(204);
          }
          if (req.method === 'DELETE') {
            const members = group.members.filter((m) => !(m.kind === kind && m.id === memberId));
            await store.update('groups', group.id, { members });
            return send(204);
          }
          return error(405, 'method not allowed');
        }
        return error(404, 'not found');
      }

      // ---- documents ----
      if (root === 'docs') {
        if (!id) {
          if (req.method === 'GET') {
            const who = await groupsOfUser(user);
            const docs = (await store.list('docs', { tenant: user.tenant }))
              .map((d) => ({ id: d.id, title: d.title, permission: permissionOf(d, user, who) }))
              .filter((d) => d.permission !== 'none')
              .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1));
            return send(200, { docs });
          }
          if (req.method === 'POST') {
            const body = await readJson(req);
            if (!body) return error(400, 'invalid JSON');
            const title = cleanText(body.title, 200);
            if (!title) return error(400, 'invalid title');
            const text = body.body === undefined ? '' : body.body;
            if (typeof text !== 'string' || text.length > 20000) return error(400, 'invalid body');
            const at = now();
            const doc = { id: newId(), tenant: user.tenant, title, body: text, createdBy: user.id, createdAt: at, updatedAt: at, grants: [{ subject: { kind: 'user', id: user.id }, permission: 'manage' }] };
            await store.insert('docs', doc);
            return send(201, docJson(doc));
          }
          return error(405, 'method not allowed');
        }

        const doc = await store.get('docs', id);
        if (!doc || doc.tenant !== user.tenant) return error(404, 'document not found');
        const permission = permissionOf(doc, user, await groupsOfUser(user));
        // Sends the refusal and returns true when the caller lacks `level`.
        const lacks = (level) => {
          if (permission === 'none') error(404, 'document not found');
          else if (RANK[permission] < RANK[level]) error(403, 'forbidden');
          else return false;
          return true;
        };

        if (!sub) {
          if (req.method === 'GET') {
            if (lacks('view')) return undefined;
            return send(200, { ...docJson(doc), permission });
          }
          if (req.method === 'PATCH') {
            if (lacks('edit')) return undefined;
            const body = await readJson(req);
            if (!body || (body.title === undefined && body.body === undefined)) return error(400, 'nothing to change');
            if (body.title !== undefined) {
              body.title = cleanText(body.title, 200);
              if (!body.title) return error(400, 'invalid title');
            }
            if (body.body !== undefined && (typeof body.body !== 'string' || body.body.length > 20000)) return error(400, 'invalid body');
            const updated = await store.update('docs', doc.id, { ...body, updatedAt: now() });
            return send(200, docJson(updated));
          }
          if (req.method === 'DELETE') {
            if (lacks('manage')) return undefined;
            await store.remove('docs', doc.id);
            return send(204);
          }
          return error(405, 'method not allowed');
        }
        if (sub === 'grants') {
          if (lacks('manage')) return undefined;
          if (!kind) {
            if (req.method === 'GET') return send(200, { grants: doc.grants });
            if (req.method === 'PUT') {
              const body = await readJson(req);
              const subject = body && body.subject;
              if (!subject || !KINDS.includes(subject.kind) || typeof subject.id !== 'string' || !subject.id) return error(400, 'invalid subject');
              if (subject.kind === 'idp' && subject.id.length > 200) return error(400, 'invalid IdP group id');
              if (!PERMISSIONS.includes(body.permission)) return error(400, 'invalid permission');
              if (!(await subjectExists(subject.kind, subject.id))) return error(404, `${subject.kind} not found`);
              const grant = { subject: { kind: subject.kind, id: subject.id }, permission: body.permission };
              const grants = doc.grants.filter((g) => !(g.subject.kind === subject.kind && g.subject.id === subject.id));
              grants.push(grant);
              await store.update('docs', doc.id, { grants });
              return send(200, grant);
            }
            return error(405, 'method not allowed');
          }
          if (req.method === 'DELETE' && memberId) {
            if (!KINDS.includes(kind)) return error(400, 'invalid kind');
            const grants = doc.grants.filter((g) => !(g.subject.kind === kind && g.subject.id === memberId));
            await store.update('docs', doc.id, { grants });
            return send(204);
          }
        }
        return error(404, 'not found');
      }

      // ---- access check ----
      if (root === 'access' && !id && req.method === 'GET') {
        if (!user.admin) return error(403, 'admins only');
        const userId = url.searchParams.get('user');
        const docId = url.searchParams.get('doc');
        if (!userId || !docId) return error(400, 'user and doc are required');
        const target = directory.user(userId);
        if (!target) return error(404, 'user not found');
        const doc = await store.get('docs', docId);
        if (!doc || doc.tenant !== user.tenant) return error(404, 'document not found');
        return send(200, { user: target.id, doc: doc.id, permission: permissionOf(doc, target, await groupsOfUser(target)) });
      }

      return error(404, 'not found');
    } catch (err) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(err) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
