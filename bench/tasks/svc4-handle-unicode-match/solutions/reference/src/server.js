'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { isHandle, handleKey, displayForm, isReserved, mentionedHandles, MAX_INPUT } = require('./handles.js');
const { hashPassword, verifyPassword } = require('./passwords.js');
const { runMigrations } = require('./migrations.js');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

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

const textOf = (value, field) => {
  if (typeof value !== 'string' || value.length < 1 || value.length > 2000) throw new HttpError(400, `${field} must be 1 to 2000 characters`);
  return value;
};

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, clock, logger.
function createServer({ store, clock = { now: () => Date.now() }, logger = silentLogger }) {
  let ready = null;
  const migrated = () => {
    if (!ready) ready = runMigrations(store, logger);
    return ready;
  };
  const now = () => new Date(clock.now()).toISOString();

  const body = async (req) => {
    const parsed = await readJson(req);
    if (parsed === undefined || parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'a JSON object of at most 16 KiB is required');
    return parsed;
  };
  const signedIn = async (req) => {
    const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization ?? '');
    const session = match ? await store.getSession(match[1]) : null;
    const member = session ? await store.memberById(session.memberId) : null;
    if (!member) throw new HttpError(401, 'sign in first');
    return member;
  };
  // Every lookup by handle goes through handleKey, so all forms of a handle find the same member.
  const findMember = async (handle) => (typeof handle === 'string' && handle.length <= MAX_INPUT ? store.memberByKey(handleKey(handle)) : null);

  const routes = {
    async register(req) {
      const { handle, password } = await body(req);
      if (!isHandle(handle)) throw new HttpError(400, 'a handle is 1 to 20 letters, digits, marks, ".", "_" or "-", starting with a letter or digit');
      if (isReserved(handle)) throw new HttpError(400, 'this handle is reserved');
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new HttpError(400, 'a password is 10 to 200 characters');
      const member = { id: crypto.randomBytes(8).toString('hex'), handle: displayForm(handle), key: handleKey(handle), passwordHash: await hashPassword(password), joinedAt: now() };
      if (!(await store.insertMember(member))) throw new HttpError(409, 'this handle is taken');
      logger.info('member registered', { id: member.id });
      return [201, { id: member.id, handle: member.handle }];
    },

    async signIn(req) {
      const { handle, password } = await body(req);
      const member = await findMember(handle);
      const ok = await verifyPassword(typeof password === 'string' ? password : '', member?.passwordHash);
      if (!member || !ok) throw new HttpError(401, 'handle or password is wrong');
      const token = crypto.randomBytes(32).toString('base64url');
      await store.putSession(token, { memberId: member.id, createdAt: now() });
      return [200, { token }];
    },

    async profile(raw) {
      let handle;
      try {
        handle = decodeURIComponent(raw);
      } catch {
        throw new HttpError(404, 'no such member');
      }
      const member = await findMember(handle);
      if (!member) throw new HttpError(404, 'no such member');
      const posts = (await store.listPosts()).filter((p) => p.authorId === member.id).length;
      return [200, { handle: member.handle, joinedAt: member.joinedAt, posts }];
    },

    async post(req) {
      const author = await signedIn(req);
      const text = textOf((await body(req)).text, 'text');
      const mentioned = [];
      for (const handle of mentionedHandles(text)) {
        const member = await findMember(handle);
        if (member && !mentioned.some((m) => m.id === member.id)) mentioned.push(member);
      }
      const post = { id: crypto.randomBytes(8).toString('hex'), authorId: author.id, author: author.handle, text, mentions: mentioned.map((m) => m.handle), at: now() };
      await store.insertPost(post);
      for (const member of mentioned) {
        if (member.id !== author.id) await store.addInboxEntry(member.id, { type: 'mention', postId: post.id, from: author.handle, at: post.at });
      }
      return [201, { id: post.id, author: post.author, text: post.text, mentions: post.mentions }];
    },

    async message(req) {
      const sender = await signedIn(req);
      const { to, text } = await body(req);
      const message = textOf(text, 'text');
      const recipient = await findMember(to);
      if (!recipient) throw new HttpError(404, 'no such member');
      await store.addInboxEntry(recipient.id, { type: 'message', from: sender.handle, text: message, at: now() });
      return [201, { ok: true }];
    },
  };

  return http.createServer(async (req, res) => {
    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    try {
      await migrated();
      const path = req.url.split('?', 1)[0];
      const parts = path.split('/').slice(1);
      let result;
      if (req.method === 'GET' && path === '/health') result = [200, { ok: true }];
      else if (req.method === 'POST' && path === '/members') result = await routes.register(req);
      else if (req.method === 'POST' && path === '/sessions') result = await routes.signIn(req);
      else if (req.method === 'GET' && parts[0] === 'members' && parts.length === 2) result = await routes.profile(parts[1]);
      else if (req.method === 'POST' && path === '/posts') result = await routes.post(req);
      else if (req.method === 'GET' && path === '/posts') result = [200, { posts: (await store.listPosts()).map(({ id, author, text, mentions, at }) => ({ id, author, text, mentions, at })) }];
      else if (req.method === 'POST' && path === '/messages') result = await routes.message(req);
      else if (req.method === 'GET' && path === '/inbox') result = [200, { entries: await store.inbox((await signedIn(req)).id) }];
      else throw new HttpError(404, 'not found');
      return send(...result);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
