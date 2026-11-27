'use strict';
const http = require('node:http');
const { createLog } = require('./log.js');
const { logPage } = require('./pages.js');

const MAX_BODY_BYTES = 16 * 1024;
const STATUSES = ['booked', 'in-progress', 'ready', 'paid', 'collected'];
const PHONE = /^[0-9 +()-]{5,20}$/;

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

const isText = (value, min, max) => typeof value === 'string' && value.length >= min && value.length <= max;

function isCalendarDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function validBooking(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const note = body.note ?? '';
  if (!isText(body.name, 1, 80) || !isText(body.bike, 1, 80) || !isText(note, 0, 1000)) return null;
  if (typeof body.phone !== 'string' || !PHONE.test(body.phone) || !isCalendarDate(body.date)) return null;
  return { name: body.name, phone: body.phone, bike: body.bike, date: body.date, note };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. See docs/spec.md.
function createServer({ store, staff, clock = { now: () => Date.now() }, log = createLog({ clock }) }) {
  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function book(req, res) {
    const booking = validBooking(await readJson(req));
    if (!booking) return send(res, 400, { error: 'invalid booking' });
    const job = await store.insert({ ...booking, status: 'booked', comments: [] });
    log.write('info', 'booking.created', { job: job.job, name: job.name, bike: job.bike, date: job.date, note: job.note });
    send(res, 201, { job: job.job });
  }

  async function update(req, res, number, user) {
    const body = await readJson(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'send a JSON object' });
    const { status, comment } = body;
    if (status === undefined && comment === undefined) return send(res, 400, { error: 'nothing to change' });
    if (status !== undefined && !STATUSES.includes(status)) return send(res, 400, { error: 'unknown status' });
    if (comment !== undefined && !isText(comment, 1, 1000)) return send(res, 400, { error: 'comments are 1 to 1000 characters' });
    const at = new Date(clock.now()).toISOString();
    const job = await store.modify(number, (current) => ({
      ...current,
      status: status ?? current.status,
      comments: comment === undefined ? current.comments : [...current.comments, { by: user.id, text: comment, at }],
    }));
    if (!job) return send(res, 404, { error: 'no such job' });
    if (status !== undefined) log.write('info', 'job.status', { job: number, status, by: user.id });
    if (comment !== undefined) log.write('info', 'job.comment', { job: number, by: user.id, text: comment });
    send(res, 200, job);
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://workshop.invalid');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });
      if (req.method === 'POST' && path === '/bookings') return await book(req, res);

      const isStaffRoute = path === '/jobs' || path.startsWith('/jobs/') || path.startsWith('/admin/');
      if (!isStaffRoute) {
        req.resume();
        return send(res, 404, { error: 'not found' });
      }
      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const user = auth ? staff.lookup(auth[1]) : null;
      if (!user) {
        req.resume();
        log.write('warn', 'auth.failed', { path });
        return send(res, 401, { error: 'sign in' });
      }

      if (path.startsWith('/admin/')) {
        req.resume();
        if (user.role !== 'owner') return send(res, 403, { error: 'for the owner only' });
        if (req.method === 'GET' && path === '/admin/log') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
          return res.end(logPage(log.text()));
        }
        if (req.method === 'GET' && path === '/admin/log.txt') {
          res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
          return res.end(log.text());
        }
        return send(res, 404, { error: 'not found' });
      }

      if (req.method === 'GET' && path === '/jobs') return send(res, 200, await store.all());
      const one = /^\/jobs\/(\d{1,9})$/.exec(path);
      if (one && req.method === 'GET') {
        const job = await store.get(Number(one[1]));
        return job ? send(res, 200, job) : send(res, 404, { error: 'no such job' });
      }
      if (one && req.method === 'PATCH') return await update(req, res, Number(one[1]), user);
      req.resume();
      send(res, 404, { error: 'not found' });
    } catch (error) {
      if (!res.headersSent) return send(res, 500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
