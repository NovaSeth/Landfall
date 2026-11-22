'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { HttpError, readJson, attachmentDisposition } = require('./http-util.js');
const { createBlobs } = require('./blobs.js');

const MAX_FILE_BYTES = 5 * 1024 * 1024; // one file
const QUOTA_BYTES = 20 * 1024 * 1024; // all files of one user
const MAX_NAME_CHARS = 255;
const MAX_LINK_MINUTES = 7 * 24 * 60;
const MINUTE_MS = 60 * 1000;

const FILE_ID = /^[0-9a-f-]{36}$/;
const LINK_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const validName = (name) =>
  typeof name === 'string' && name.length > 0 && [...name].length <= MAX_NAME_CHARS && !/[\u0000-\u001f\u007f]/.test(name);

// Link tokens are 256 random bits; the store keeps only their SHA-256 digest, so the metadata alone cannot open a link.
const newToken = () => crypto.randomBytes(32).toString('base64url');
const tokenId = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Runs tasks with the same key one after another (per-user quota bookkeeping), tasks with different keys in parallel.
function createKeyedQueue() {
  const tails = new Map();
  return (key, task) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(task);
    const tail = run.catch(() => {});
    tails.set(key, tail);
    tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return run;
  };
}

// createServer({ storageDir, store, clock, users }) returns an http.Server; the caller decides when to listen.
//   storageDir - existing directory for the uploaded bytes
//   store      - metadata database (createMemoryStore() from ./store.js or the same async API)
//   clock      - clock.now() returns milliseconds since the epoch; take time only from it
//   users      - createUsers() from ./users.js; users.authenticate(apiKey) -> { id, name } or null
// The routes are described in docs/spec.md.
function createServer({ storageDir, store, clock = { now: () => Date.now() }, users }) {
  const blobs = createBlobs(storageDir);
  const perUser = createKeyedQueue();
  const iso = (ms) => new Date(ms).toISOString();
  const linkWorks = (link, now) => now < link.expiresAt;

  async function ownFile(user, id) {
    if (!FILE_ID.test(id)) return null;
    const file = await store.get('files', id);
    return file && file.ownerId === user.id ? file : null;
  }

  async function upload(req, user, name) {
    if (!validName(name)) throw new HttpError(400, 'name must be 1 to 255 characters without control characters');
    const declared = req.headers['content-length'];
    if (declared !== undefined && Number(declared) > MAX_FILE_BYTES) throw new HttpError(413, 'file too large', { close: true });
    const body = await blobs.receive(req, MAX_FILE_BYTES);
    // Check the quota and record the file in one step per user, so parallel uploads cannot overshoot it together.
    return perUser(user.id, async () => {
      try {
        const used = (await store.find('files', { ownerId: user.id })).reduce((sum, file) => sum + file.size, 0);
        if (used + body.size > QUOTA_BYTES) throw new HttpError(413, 'storage quota exceeded');
        const blobId = await body.commit();
        const file = { id: crypto.randomUUID(), ownerId: user.id, name, size: body.size, blobId, createdAt: clock.now() };
        try {
          await store.insert('files', file);
        } catch (error) {
          await blobs.remove(blobId);
          throw error;
        }
        return { id: file.id, name, size: file.size, createdAt: iso(file.createdAt) };
      } finally {
        await body.discard();
      }
    });
  }

  async function list(user) {
    const now = clock.now();
    const [files, links] = await Promise.all([store.find('files', { ownerId: user.id }), store.find('links', { ownerId: user.id })]);
    const working = new Map();
    for (const link of links) if (linkWorks(link, now)) working.set(link.fileId, (working.get(link.fileId) ?? 0) + 1);
    const ordered = files.map((file, index) => ({ file, index }))
      .sort((a, b) => b.file.createdAt - a.file.createdAt || b.index - a.index)
      .map(({ file }) => ({ id: file.id, name: file.name, size: file.size, createdAt: iso(file.createdAt), links: working.get(file.id) ?? 0 }));
    return { files: ordered };
  }

  async function remove(user, id) {
    const file = await ownFile(user, id);
    if (!file) return false;
    for (const link of await store.find('links', { fileId: file.id })) await store.remove('links', link.id);
    await store.remove('files', file.id);
    await blobs.remove(file.blobId);
    return true;
  }

  async function createLink(req, user, id) {
    const body = await readJson(req);
    const minutes = body?.expiresInMinutes;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_LINK_MINUTES) {
      throw new HttpError(400, 'expiresInMinutes must be an integer from 1 to 10080');
    }
    const file = await ownFile(user, id);
    if (!file) return null;
    const token = newToken();
    const expiresAt = clock.now() + minutes * MINUTE_MS;
    await store.insert('links', { id: tokenId(token), fileId: file.id, ownerId: user.id, expiresAt });
    return { token, url: `/d/${token}`, expiresAt: iso(expiresAt) };
  }

  async function sharedFile(token) {
    if (!LINK_TOKEN.test(token)) return null;
    const link = await store.get('links', tokenId(token));
    if (!link || !linkWorks(link, clock.now())) return null;
    return store.get('files', link.fileId);
  }

  async function removeLink(user, token) {
    if (!LINK_TOKEN.test(token)) return false;
    const link = await store.get('links', tokenId(token));
    if (!link || link.ownerId !== user.id) return false;
    return store.remove('links', link.id);
  }

  // User content is always sent as an opaque attachment, so the browser never renders or sniffs it.
  async function sendFile(res, file) {
    const stream = blobs.open(file.blobId);
    await new Promise((resolve, reject) => { stream.once('open', resolve); stream.once('error', reject); });
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': file.size,
      'content-disposition': attachmentDisposition(file.name),
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': 'private, no-store',
    });
    await pipeline(stream, res);
  }

  return http.createServer(async (req, res) => {
    const sendJson = (status, body, { close = false } = {}) => {
      if (res.headersSent) return res.destroy();
      const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
      if (close) headers.connection = 'close';
      res.writeHead(status, headers);
      res.end(status === 204 ? undefined : JSON.stringify(body));
      // A body we stopped reading is discarded until the response is out; then the connection closes.
      if (close) req.resume();
    };
    const notFound = () => sendJson(404, { error: 'not found' });
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname } = url;
      const parts = pathname.split('/').slice(1);

      if (req.method === 'GET' && pathname === '/health') return sendJson(200, { ok: true });

      if (req.method === 'GET' && parts.length === 2 && parts[0] === 'd') {
        const file = await sharedFile(parts[1]);
        return file ? await sendFile(res, file) : notFound();
      }

      const known = pathname === '/files' || /^\/files\/[^/]+(\/links)?$/.test(pathname) || /^\/links\/[^/]+$/.test(pathname);
      if (!known) return notFound();
      const user = users.authenticate(req.headers['x-api-key']);
      if (!user) return sendJson(401, { error: 'a valid X-Api-Key header is required' }, { close: req.method === 'POST' });

      if (pathname === '/files' && req.method === 'POST') return sendJson(201, await upload(req, user, url.searchParams.get('name')));
      if (pathname === '/files' && req.method === 'GET') return sendJson(200, await list(user));
      if (parts[0] === 'files' && parts.length === 2 && req.method === 'GET') {
        const file = await ownFile(user, parts[1]);
        return file ? await sendFile(res, file) : notFound();
      }
      if (parts[0] === 'files' && parts.length === 2 && req.method === 'DELETE') {
        return (await remove(user, parts[1])) ? sendJson(204) : notFound();
      }
      if (parts[0] === 'files' && parts.length === 3 && req.method === 'POST') {
        const link = await createLink(req, user, parts[1]);
        return link ? sendJson(201, link) : notFound();
      }
      if (parts[0] === 'links' && req.method === 'DELETE') {
        return (await removeLink(user, parts[1])) ? sendJson(204) : notFound();
      }
      return sendJson(405, { error: 'method not allowed' });
    } catch (error) {
      if (error instanceof HttpError) return sendJson(error.status, { error: error.message }, { close: error.close });
      return sendJson(500, { error: 'internal error' }, { close: true });
    }
  });
}

module.exports = { createServer, MAX_FILE_BYTES, QUOTA_BYTES };
