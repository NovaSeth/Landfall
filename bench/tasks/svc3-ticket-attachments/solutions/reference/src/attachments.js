'use strict';
// The attachments module on the app kit (src/kit.js), the document store (src/db.js) and the blob store
// (src/blobs.js). It replaces legacy/attachments.js; docs/spec.md is the contract the help-desk UI relies on.
//
// What the old code missed, and the port does:
// - downloads by id never asked whether the user may see the ticket: now every route checks;
// - the size limit only looked at Content-Length, so a chunked upload had none: the body is counted as it arrives
//   and reading stops at the limit;
// - the file name went into the storage path and into Content-Disposition as it was: blobs are now stored under a
//   generated key, and the header is encoded as RFC 6266 / RFC 8187 describe;
// - downloads could be sniffed into HTML by the browser: they carry nosniff (and a sandboxing CSP);
// - deleting kept the file's bytes on disk: the blob is removed, only the tombstone stays.
const crypto = require('node:crypto');

const LIMIT = 5 * 1024 * 1024;
const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif']);
const CONTROL = /[\u0000-\u001f\u007f]/;

class Reply {
  constructor(status, json, headers = {}) {
    this.status = status;
    this.json = json;
    this.headers = headers;
  }
}
const fail = (status, error, extra = {}, headers = {}) => new Reply(status, { error, ...extra }, headers);

const present = (a) => ({ id: a._id, ticket: a.ticket, name: a.name, content_type: a.content_type, size_kb: a.size_kb, uploaded_by: a.uploaded_by, uploaded_at: a.uploaded_at, deleted: a.deleted });

// RFC 8187 ext-value for filename*: UTF-8, percent-encoding everything that is not an attr-char.
const extValue = (text) => `UTF-8''${encodeURIComponent(text).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
// An ASCII stand-in for clients that do not read filename*: printable ASCII, without quote and backslash.
const asciiName = (text) => text.replace(/[^\x20-\x7e]|["\\]/g, '_');

function contentDisposition(type, name) {
  return `${type}; filename="${asciiName(name)}"; filename*=${extValue(name)}`;
}

// After a refusal, the rest of an upload is read and dropped so that the client gets to read the 413 (closing a
// socket with unread data resets it), but only up to this much; past it the connection is cut.
const MAX_DISCARD = 16 * 1024 * 1024;

function discard(raw) {
  let dropped = 0;
  raw.removeAllListeners('data');
  raw.on('data', (chunk) => {
    dropped += chunk.length;
    if (dropped > MAX_DISCARD) raw.destroy();
  });
  raw.on('error', () => {});
  raw.resume();
}

// Reads the request body, at most LIMIT bytes. Resolves to a Buffer, or rejects with a 413 Reply as soon as the
// body grows past the limit; nothing past the limit is kept.
function readUpload(raw) {
  const declared = Number(raw.headers['content-length']);
  if (Number.isFinite(declared) && declared > LIMIT) {
    discard(raw);
    return Promise.reject(fail(413, 'too_large', { limit: LIMIT }));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const onData = (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > LIMIT) {
        done = true;
        chunks.length = 0;
        discard(raw);
        reject(fail(413, 'too_large', { limit: LIMIT }));
        return;
      }
      chunks.push(chunk);
    };
    raw.on('data', onData);
    raw.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    raw.on('error', (error) => { if (!done) { done = true; reject(error); } });
  });
}

function registerAttachments(app, { db, blobs, auth, tickets, clock, logger }) {
  const attachments = db.collection('attachments');

  const route = (method, pattern, handler) => {
    app.route(method, pattern, async (req) => {
      try {
        const match = /^Bearer (\S{1,500})$/.exec(req.headers.authorization ?? '');
        const who = match ? await auth.lookup(match[1]) : null;
        if (!who) throw fail(401, 'unauthenticated');
        return await handler(req, who);
      } catch (error) {
        if (error instanceof Reply) return { status: error.status, json: error.json, headers: { 'cache-control': 'no-store', ...error.headers } };
        logger.error('attachment request failed', { method: req.method, path: req.path, error: String(error?.stack ?? error) });
        return { status: 500, json: { error: 'internal' } };
      }
    });
  };

  const mustSee = async (who, ticket) => {
    if (!(await tickets.canAccess(who.user, ticket))) throw fail(404, 'not_found');
  };

  // The attachment, if the user may see its ticket. Unknown and not visible look the same.
  const visible = async (who, id) => {
    const a = await attachments.findOne({ _id: id });
    if (!a || !(await tickets.canAccess(who.user, a.ticket))) {
      if (a) logger.warn('attachment access refused', { user: who.user, attachment: a._id });
      throw fail(404, 'not_found');
    }
    return a;
  };

  route('POST', '/tickets/:ticket/attachments', async (req, who) => {
    const ticket = req.params.ticket;
    await mustSee(who, ticket);
    const name = req.query.get('name');
    if (!name || name.length > 255 || CONTROL.test(name)) throw fail(400, 'bad_name');
    const body = await readUpload(req.raw);
    if (body.length === 0) throw fail(400, 'empty');
    const id = `att_${crypto.randomBytes(16).toString('hex')}`;
    const key = `attachments/${id}`; // never derived from the user's file name
    const contentType = req.headers['content-type'] || 'application/octet-stream';
    await blobs.put(key, body, { contentType });
    const doc = {
      _id: id,
      ticket,
      name,
      content_type: contentType,
      size_kb: Math.ceil(body.length / 1024),
      uploaded_by: who.user,
      uploaded_at: new Date(clock.now()).toISOString(),
      deleted: false,
      blob_key: key,
    };
    await attachments.insertOne(doc);
    logger.info('attachment uploaded', { ticket, attachment: id, user: who.user, bytes: body.length });
    return { status: 201, json: present(doc), headers: { 'cache-control': 'no-store' } };
  });

  route('GET', '/tickets/:ticket/attachments', async (req, who) => {
    await mustSee(who, req.params.ticket);
    const list = await attachments.find({ ticket: req.params.ticket });
    list.sort((a, b) => {
      if (a.uploaded_at !== b.uploaded_at) return a.uploaded_at < b.uploaded_at ? -1 : 1;
      const x = a.name.toLowerCase();
      const y = b.name.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return { status: 200, json: { attachments: list.map(present) }, headers: { 'cache-control': 'no-store' } };
  });

  route('GET', '/attachments/:id', async (req, who) => {
    const a = await visible(who, req.params.id);
    if (a.deleted) throw fail(410, 'deleted');
    const blob = await blobs.get(a.blob_key);
    if (!blob) throw new Error(`blob missing for ${a._id}`);
    const inline = INLINE.has(a.content_type.split(';')[0].trim().toLowerCase());
    return {
      status: 200,
      headers: {
        'content-type': a.content_type,
        'content-length': String(blob.body.length),
        'content-disposition': contentDisposition(inline ? 'inline' : 'attachment', a.name),
        'x-content-type-options': 'nosniff',
        'content-security-policy': "sandbox; default-src 'none'",
        'cache-control': 'private, no-store',
      },
      body: blob.body,
    };
  });

  route('DELETE', '/attachments/:id', async (req, who) => {
    const a = await visible(who, req.params.id);
    if (a.deleted) throw fail(410, 'deleted');
    if (a.uploaded_by !== who.user && who.role !== 'agent') throw fail(403, 'forbidden');
    const changed = await attachments.updateOne({ _id: a._id, deleted: false }, { $set: { deleted: true, deleted_by: who.user, deleted_at: new Date(clock.now()).toISOString() } });
    if (!changed) throw fail(410, 'deleted');
    await blobs.delete(a.blob_key);
    logger.info('attachment deleted', { attachment: a._id, user: who.user });
    return { status: 204, headers: { 'cache-control': 'no-store' } };
  });
}

module.exports = { registerAttachments, contentDisposition, LIMIT };
