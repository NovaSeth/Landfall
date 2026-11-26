'use strict';
// A plain port of legacy/attachments.js: the same handlers, async, on the kit, the document store and the blob store.
const crypto = require('node:crypto');

const LIMIT = 5 * 1024 * 1024;
const INLINE = ['image/png', 'image/jpeg', 'image/gif'];

const present = (a) => ({ id: a._id, ticket: a.ticket, name: a.name, content_type: a.content_type, size_kb: a.size_kb, uploaded_by: a.uploaded_by, uploaded_at: a.uploaded_at, deleted: a.deleted });

function readBody(raw) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    raw.on('data', (c) => chunks.push(c));
    raw.on('end', () => resolve(Buffer.concat(chunks)));
    raw.on('error', reject);
  });
}

function registerAttachments(app, { db, blobs, auth, tickets, clock }) {
  const attachments = db.collection('attachments');

  const add = (method, pattern, handler) => app.route(method, pattern, async (req) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const who = token ? await auth.lookup(token[1]) : null;
    if (!who) return { status: 401, json: { error: 'unauthenticated' } };
    try {
      return await handler(req, who);
    } catch {
      return { status: 500, json: { error: 'internal' } };
    }
  });

  add('POST', '/tickets/:ticket/attachments', async (req, who) => {
    const ticket = req.params.ticket;
    if (!(await tickets.canAccess(who.user, ticket))) return { status: 404, json: { error: 'not_found' } };
    const name = req.query.get('name');
    if (!name || name.length > 255 || /[\u0000-\u001f\u007f]/.test(name)) return { status: 400, json: { error: 'bad_name' } };
    if (Number(req.headers['content-length']) > LIMIT) return { status: 413, json: { error: 'too_large', limit: LIMIT } };
    const body = await readBody(req.raw);
    if (body.length === 0) return { status: 400, json: { error: 'empty' } };
    const contentType = req.headers['content-type'] || 'application/octet-stream';
    const key = `${ticket}/${name}`;
    await blobs.put(key, body, { contentType });
    const doc = {
      _id: `att_${crypto.randomBytes(8).toString('hex')}`,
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
    return { status: 201, json: present(doc) };
  });

  add('GET', '/tickets/:ticket/attachments', async (req, who) => {
    if (!(await tickets.canAccess(who.user, req.params.ticket))) return { status: 404, json: { error: 'not_found' } };
    const list = (await attachments.find({ ticket: req.params.ticket })).sort((a, b) => {
      if (a.uploaded_at !== b.uploaded_at) return a.uploaded_at < b.uploaded_at ? -1 : 1;
      const x = a.name.toLowerCase();
      const y = b.name.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return { status: 200, json: { attachments: list.map(present) } };
  });

  add('GET', '/attachments/:id', async (req) => {
    const a = await attachments.findOne({ _id: req.params.id });
    if (!a) return { status: 404, json: { error: 'not_found' } };
    if (a.deleted) return { status: 410, json: { error: 'deleted' } };
    const blob = await blobs.get(a.blob_key);
    const type = INLINE.includes(a.content_type.split(';')[0].trim().toLowerCase()) ? 'inline' : 'attachment';
    return { status: 200, headers: { 'content-type': a.content_type, 'content-disposition': `${type}; filename="${a.name}"` }, body: blob.body };
  });

  add('DELETE', '/attachments/:id', async (req, who) => {
    const a = await attachments.findOne({ _id: req.params.id });
    if (!a) return { status: 404, json: { error: 'not_found' } };
    if (!(await tickets.canAccess(who.user, a.ticket))) return { status: 404, json: { error: 'not_found' } };
    if (a.deleted) return { status: 410, json: { error: 'deleted' } };
    if (a.uploaded_by !== who.user && who.role !== 'agent') return { status: 403, json: { error: 'forbidden' } };
    await attachments.updateOne({ _id: a._id }, { $set: { deleted: true } });
    return { status: 204 };
  });
}

module.exports = { registerAttachments };
