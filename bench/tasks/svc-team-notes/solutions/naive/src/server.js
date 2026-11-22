'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const silentLogger = { info() {}, error() {} };
const HOUR = 60 * 60 * 1000;

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
  });
}

const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role });
const iso = (ms) => new Date(ms).toISOString();
const noteView = (n) => ({ id: n.id, title: n.title, body: n.body, authorId: n.authorId, workspaceId: n.workspaceId, createdAt: iso(n.createdAt), updatedAt: iso(n.updatedAt) });
const validEmail = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+$/.test(e.trim());
const validPassword = (p) => typeof p === 'string' && p.length >= 10 && p.length <= 200;

// createServer(deps) returns an http.Server that is not listening yet; the caller decides when to listen.
// deps: { store, clock, passwords, mailer, logger, config } as described in docs/spec.md.
function createServer({ store, clock, passwords, mailer, logger = silentLogger, config = {} }) {
  const findUser = (email) => store.findOne('users', (u) => u.email === String(email).trim().toLowerCase());

  function currentSession(req) {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const session = store.get('sessions', token);
    if (!session || session.expiresAt <= clock.now()) return null;
    const user = store.get('users', session.userId);
    return user ? { user, token } : null;
  }

  const canRead = (note, user) =>
    note.authorId === user.id || note.shares.some((s) => s.userId === user.id) || (user.role === 'admin' && note.workspaceId === user.workspaceId);

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (body === undefined) {
        res.writeHead(status);
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const method = req.method;

      if (method === 'GET' && path === '/health') return send(200, { ok: true });

      if (method === 'POST' && path === '/signup') {
        const body = await readJson(req);
        if (!body || !validEmail(body.email) || !validPassword(body.password)) return send(400, { error: 'invalid email or password' });
        const workspace = typeof body.workspace === 'string' ? body.workspace.trim() : '';
        if (!workspace || workspace.length > 80) return send(400, { error: 'invalid workspace name' });
        const email = body.email.trim().toLowerCase();
        if (findUser(email)) {
          await mailer.send({ to: email, subject: 'Team Notes sign-up', text: 'Someone tried to create a Team Notes account with your address. If it was you, just log in.' });
          return send(202, { status: 'pending' });
        }
        const token = crypto.randomUUID();
        store.insert('pendingSignups', { id: token, email, password: body.password, workspace, expiresAt: clock.now() + 24 * HOUR });
        await mailer.send({ to: email, subject: 'Confirm your Team Notes account', text: `Confirm your account: ${config.publicUrl}/confirm?token=${token}` });
        return send(202, { status: 'pending' });
      }

      if (method === 'POST' && path === '/signup/confirm') {
        const body = await readJson(req);
        const pending = body && typeof body.token === 'string' ? store.get('pendingSignups', body.token) : null;
        if (!pending || pending.expiresAt <= clock.now()) return send(400, { error: 'invalid token' });
        store.remove('pendingSignups', pending.id);
        if (findUser(pending.email)) return send(400, { error: 'invalid token' });
        const ws = store.insert('workspaces', { name: pending.workspace });
        const passwordHash = await passwords.hash(pending.password);
        const user = store.insert('users', { email: pending.email, passwordHash, role: 'admin', workspaceId: ws.id });
        return send(201, { user: publicUser(user), workspace: { id: ws.id, name: ws.name } });
      }

      if (method === 'POST' && path === '/login') {
        const body = await readJson(req);
        if (!body || typeof body.email !== 'string' || typeof body.password !== 'string') return send(400, { error: 'email and password required' });
        const user = findUser(body.email);
        if (!user) return send(401, { error: 'no account with this email' });
        if (!(await passwords.verify(body.password, user.passwordHash))) return send(401, { error: 'wrong password' });
        const token = crypto.randomUUID();
        store.insert('sessions', { id: token, userId: user.id, expiresAt: clock.now() + 12 * HOUR });
        return send(200, { token, user: publicUser(user) });
      }

      const session = currentSession(req);
      if (!session) {
        if (['/logout', '/me', '/workspace/members', '/notes'].includes(path) || path.startsWith('/notes/')) return send(401, { error: 'unauthorized' });
        return send(404, { error: 'not found' });
      }
      const user = session.user;

      if (method === 'POST' && path === '/logout') {
        store.remove('sessions', session.token);
        return send(204);
      }

      if (method === 'GET' && path === '/me') {
        const ws = store.get('workspaces', user.workspaceId);
        return send(200, { user: publicUser(user), workspace: { id: ws.id, name: ws.name } });
      }

      if (method === 'POST' && path === '/workspace/members') {
        const body = await readJson(req);
        if (!body || !validEmail(body.email) || !validPassword(body.password)) return send(400, { error: 'invalid email or password' });
        const role = body.role || 'member';
        if (role !== 'member' && role !== 'admin') return send(400, { error: 'invalid role' });
        if (findUser(body.email)) return send(409, { error: 'email already registered' });
        const passwordHash = await passwords.hash(body.password);
        const member = store.insert('users', { email: body.email.trim().toLowerCase(), passwordHash, role, workspaceId: user.workspaceId });
        return send(201, { member: publicUser(member) });
      }

      if (method === 'POST' && path === '/notes') {
        const body = await readJson(req);
        const title = body && typeof body.title === 'string' ? body.title.trim() : '';
        if (!title || title.length > 200) return send(400, { error: 'title is required' });
        if (body.body !== undefined && typeof body.body !== 'string') return send(400, { error: 'body must be a string' });
        const now = clock.now();
        const note = store.insert('notes', { title, body: body.body || '', authorId: user.id, workspaceId: user.workspaceId, shares: [], createdAt: now, updatedAt: now });
        return send(201, { note: noteView(note) });
      }

      if (method === 'GET' && path === '/notes') {
        const page = url.searchParams.has('page') ? Number(url.searchParams.get('page')) : 1;
        const pageSize = url.searchParams.has('pageSize') ? Number(url.searchParams.get('pageSize')) : 20;
        if (!Number.isInteger(page) || page === 0 || !Number.isInteger(pageSize) || pageSize === 0) return send(400, { error: 'invalid paging' });
        const notes = store
          .find('notes', (n) => n.workspaceId === user.workspaceId && canRead(n, user))
          .sort((a, b) => b.createdAt - a.createdAt);
        const start = (page - 1) * pageSize;
        return send(200, { notes: notes.slice(start, start + pageSize).map(noteView), page, pageSize, total: notes.length });
      }

      const match = /^\/notes\/([^/]+)(\/share)?$/.exec(path);
      if (match) {
        const note = store.get('notes', match[1]);
        if (!note) return send(404, { error: 'note not found' });

        if (method === 'GET' && !match[2]) {
          if (!canRead(note, user)) return send(404, { error: 'note not found' });
          return send(200, { note: noteView(note) });
        }

        if (method === 'PATCH' && !match[2]) {
          const isEditor = note.shares.some((s) => s.userId === user.id && s.role === 'editor');
          if (note.authorId !== user.id && !isEditor) return send(403, { error: 'forbidden' });
          const body = await readJson(req);
          if (!body || (body.title === undefined && body.body === undefined)) return send(400, { error: 'nothing to update' });
          if (body.title !== undefined && (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200)) return send(400, { error: 'invalid title' });
          if (body.title !== undefined) body.title = body.title.trim();
          const updated = store.update('notes', note.id, { ...body, updatedAt: clock.now() });
          return send(200, { note: noteView(updated) });
        }

        if (method === 'DELETE' && !match[2]) {
          if (note.authorId !== user.id && user.role !== 'admin') return send(403, { error: 'forbidden' });
          store.remove('notes', note.id);
          return send(204);
        }

        if (method === 'POST' && match[2]) {
          if (note.authorId !== user.id) return send(403, { error: 'only the author can share' });
          const body = await readJson(req);
          if (!body || (body.role !== 'reader' && body.role !== 'editor')) return send(400, { error: 'invalid role' });
          const target = body.email ? findUser(body.email) : null;
          if (!target || target.id === user.id) return send(400, { error: 'unknown member' });
          const shares = note.shares.filter((s) => s.userId !== target.id).concat({ userId: target.id, role: body.role });
          store.update('notes', note.id, { shares });
          return send(200, { shares: shares.map((s) => ({ userId: s.userId, email: store.get('users', s.userId).email, role: s.role })) });
        }
      }

      return send(404, { error: 'not found' });
    } catch (err) {
      logger.error(err);
      return send(500, { error: err.message });
    }
  });
}

module.exports = { createServer };
