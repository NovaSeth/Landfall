'use strict';
// The attachments module on the old router, storing files on the local disk with callbacks (being retired). This
// is what runs in production today; docs/spec.md describes its behaviour, which the help-desk UI relies on.
//   <dir>/<ticket>/<file name>      the file
//   <dir>/meta.json                 every attachment's metadata
const fs = require('node:fs');
const path = require('node:path');

const LIMIT = 5 * 1024 * 1024;
const INLINE = ['image/png', 'image/jpeg', 'image/gif'];

function register(router, { dir, tickets, clock }) {
  const metaFile = path.join(dir, 'meta.json');
  const loadMeta = (cb) => fs.readFile(metaFile, 'utf8', (err, text) => cb(null, err ? [] : JSON.parse(text)));
  const saveMeta = (list, cb) => fs.writeFile(metaFile, JSON.stringify(list), cb);
  let nextId = 1;

  const present = (a) => ({ id: a.id, ticket: a.ticket, name: a.name, content_type: a.content_type, size_kb: a.size_kb, uploaded_by: a.uploaded_by, uploaded_at: a.uploaded_at, deleted: a.deleted });

  router.add('POST', /^\/tickets\/([^/]+)\/attachments$/, (ctx, done) => {
    tickets.canAccess(ctx.who.user, ctx.params[0], (err, ok) => {
      if (err) return done(err);
      if (!ok) return done(null, 404, { error: 'not_found' });
      const name = ctx.query.get('name');
      if (!name || name.length > 255 || /[\u0000-\u001f\u007f]/.test(name)) return done(null, 400, { error: 'bad_name' });
      if (Number(ctx.req.headers['content-length']) > LIMIT) return done(null, 413, { error: 'too_large', limit: LIMIT });
      const chunks = [];
      ctx.req.on('data', (c) => chunks.push(c));
      ctx.req.on('end', () => {
        const body = Buffer.concat(chunks);
        if (body.length === 0) return done(null, 400, { error: 'empty' });
        const folder = path.join(dir, ctx.params[0]);
        fs.mkdir(folder, { recursive: true }, (err2) => {
          if (err2) return done(err2);
          // basename: the old disk layout keeps every ticket's files in its own folder
          fs.writeFile(path.join(folder, path.basename(name)), body, (err3) => {
            if (err3) return done(err3);
            loadMeta((err4, list) => {
              const attachment = {
                id: `att-${nextId++}`,
                ticket: ctx.params[0],
                name,
                content_type: ctx.req.headers['content-type'] || 'application/octet-stream',
                size_kb: Math.ceil(body.length / 1024),
                uploaded_by: ctx.who.user,
                uploaded_at: new Date(clock.now()).toISOString(),
                deleted: false,
              };
              list.push(attachment);
              saveMeta(list, (err5) => (err5 ? done(err5) : done(null, 201, present(attachment))));
            });
          });
        });
      });
    });
  });

  router.add('GET', /^\/tickets\/([^/]+)\/attachments$/, (ctx, done) => {
    tickets.canAccess(ctx.who.user, ctx.params[0], (err, ok) => {
      if (err) return done(err);
      if (!ok) return done(null, 404, { error: 'not_found' });
      loadMeta((err2, list) => {
        const mine = list.filter((a) => a.ticket === ctx.params[0]).sort((a, b) => {
          if (a.uploaded_at !== b.uploaded_at) return a.uploaded_at < b.uploaded_at ? -1 : 1;
          const x = a.name.toLowerCase();
          const y = b.name.toLowerCase();
          return x < y ? -1 : x > y ? 1 : 0;
        });
        return done(null, 200, { attachments: mine.map(present) });
      });
    });
  });

  router.add('GET', /^\/attachments\/([^/]+)$/, (ctx, done) => {
    loadMeta((err, list) => {
      const a = list.find((x) => x.id === ctx.params[0]);
      if (!a) return done(null, 404, { error: 'not_found' });
      if (a.deleted) return done(null, 410, { error: 'deleted' });
      fs.readFile(path.join(dir, a.ticket, path.basename(a.name)), (err2, body) => {
        if (err2) return done(err2);
        const type = INLINE.includes(a.content_type.split(';')[0].trim().toLowerCase()) ? 'inline' : 'attachment';
        return done(null, 200, body, { 'content-type': a.content_type, 'content-disposition': `${type}; filename="${a.name}"` });
      });
    });
  });

  router.add('DELETE', /^\/attachments\/([^/]+)$/, (ctx, done) => {
    loadMeta((err, list) => {
      const a = list.find((x) => x.id === ctx.params[0]);
      if (!a) return done(null, 404, { error: 'not_found' });
      tickets.canAccess(ctx.who.user, a.ticket, (err2, ok) => {
        if (err2) return done(err2);
        if (!ok) return done(null, 404, { error: 'not_found' });
        if (a.deleted) return done(null, 410, { error: 'deleted' });
        if (a.uploaded_by !== ctx.who.user && ctx.who.role !== 'agent') return done(null, 403, { error: 'forbidden' });
        a.deleted = true; // the list keeps a tombstone
        return saveMeta(list, (err3) => (err3 ? done(err3) : done(null, 204)));
      });
    });
  });
}

module.exports = { register, LIMIT };
