'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { decodeCursor, parseLimit, pageOf } = require('./paging.js');

const MAX_BODY_BYTES = 64 * 1024;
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

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const threadOut = (t) => ({ id: t.id, board: t.board, title: t.title, body: t.body, author: t.author, createdAt: t.createdAt });
const replyOut = (r) => ({ id: r.id, threadId: r.threadId, author: r.author, body: r.body, hidden: r.hidden, createdAt: r.createdAt });
const memberOut = (m) => ({ id: m.id, name: m.name, joinedAt: m.joinedAt });

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, members, clock, logger, config.
function createServer({ store, members, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const boards = new Map((config.boards ?? []).map((b) => [b.id, b]));
  const now = () => new Date(clock.now()).toISOString();
  const isModerator = (member) => member.role === 'moderator';
  const canRead = (member, board) => Boolean(board) && (isModerator(member) || board.members === null || board.members.includes(member.id));

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (status === 204) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(body));
    };
    const fail = (status, message) => send(status, { error: message });

    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const me = auth ? members.userFor(auth[1]) : null;
      if (!me) return fail(401, 'sign in first');

      // Paging parameters shared by the lists: { limit, after } or { error }. The cursor gives a position only.
      const paging = (list) => {
        const limits = url.searchParams.getAll('limit');
        const cursors = url.searchParams.getAll('cursor');
        if (limits.length > 1 || cursors.length > 1) return { error: 'limit and cursor may be given once' };
        const limit = parseLimit(limits[0] ?? null);
        if (limit === null) return { error: 'limit must be a positive whole number' };
        if (cursors.length === 0) return { limit, after: null };
        const after = decodeCursor(cursors[0], list);
        return after ? { limit, after } : { error: 'cursor is not valid for this list' };
      };

      if (path === '/boards' && req.method === 'GET') {
        return send(200, { boards: [...boards.values()].filter((b) => canRead(me, b)).map((b) => ({ id: b.id, name: b.name })) });
      }

      const boardRoute = /^\/boards\/([^/]+)\/threads$/.exec(path);
      if (boardRoute) {
        const board = boards.get(boardRoute[1]);
        if (!canRead(me, board)) return fail(404, 'no such board');

        if (req.method === 'POST') {
          const body = await readJson(req);
          if (!isObject(body) || !validText(body.title, 200) || !validText(body.body, 10000)) return fail(400, 'title (at most 200 characters) and body (at most 10000) are required');
          const thread = { id: crypto.randomUUID(), seq: await store.nextSeq(), board: board.id, title: body.title.trim(), body: body.body, author: me.id, authorEmail: me.email, createdAt: now() };
          await store.insert('threads', thread);
          return send(201, threadOut(thread));
        }

        if (req.method === 'GET') {
          const p = paging('threads');
          if (p.error) return fail(400, p.error);
          const threads = await store.find('threads', (t) => t.board === board.id);
          const { page, next } = pageOf(threads, { list: 'threads', key: 'createdAt', seqKey: 'seq', order: 'desc', limit: p.limit, after: p.after });
          return send(200, { threads: page.map(threadOut), next });
        }
      }

      const threadRoute = /^\/threads\/([^/]+)\/replies$/.exec(path);
      if (threadRoute) {
        const thread = await store.get('threads', threadRoute[1]);
        if (!thread || !canRead(me, boards.get(thread.board))) return fail(404, 'no such thread');

        if (req.method === 'POST') {
          const body = await readJson(req);
          if (!isObject(body) || !validText(body.body, 10000)) return fail(400, 'body is required (at most 10000 characters)');
          const reply = { id: crypto.randomUUID(), seq: await store.nextSeq(), threadId: thread.id, board: thread.board, author: me.id, authorEmail: me.email, body: body.body, hidden: false, createdAt: now() };
          await store.insert('replies', reply);
          return send(201, replyOut(reply));
        }

        if (req.method === 'GET') {
          const p = paging('replies');
          if (p.error) return fail(400, p.error);
          // The thread and who may see hidden replies come from this request, never from the cursor.
          const includeHidden = isModerator(me);
          const replies = await store.find('replies', (r) => r.threadId === thread.id && (includeHidden || !r.hidden));
          const { page, next } = pageOf(replies, { list: 'replies', key: 'createdAt', seqKey: 'seq', order: 'asc', limit: p.limit, after: p.after });
          return send(200, { replies: page.map(replyOut), next });
        }
      }

      const hideRoute = /^\/replies\/([^/]+)\/hide$/.exec(path);
      if (hideRoute && req.method === 'POST') {
        if (!isModerator(me)) return fail(403, 'only moderators can hide replies');
        const updated = await store.update('replies', hideRoute[1], { hidden: true });
        if (!updated) return fail(404, 'no such reply');
        logger.info('reply hidden', { replyId: updated.id, moderator: me.id });
        return send(204);
      }

      if (path === '/members' && req.method === 'GET') {
        const p = paging('members');
        if (p.error) return fail(400, p.error);
        const { page, next } = pageOf(members.list(), { list: 'members', key: 'joinedAt', seqKey: 'number', order: 'asc', limit: p.limit, after: p.after });
        return send(200, { members: page.map(memberOut), next });
      }

      return fail(404, 'not found');
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return fail(500, 'internal error');
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
