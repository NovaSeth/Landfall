'use strict';
// LEGACY. The loans module as it ran on the old stack: a hand-rolled router, error-first callbacks and the
// synchronous table layer in ./db.js. It is kept until the cut-over; new code must not depend on it.
//
// Tables: copies { barcode, title, replacement_cents }
//         loans  { id, barcode, memberId, loanedOn, due_dt, renewals, returnedOn, fine, note }
const http = require('node:http');

const LOAN_DAYS = 21;
const RENEW_DAYS = 14;
const MAX_RENEWALS = 2;
const MAX_ACTIVE = 5;
const FINE_PER_DAY = 25;

function day(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}
function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return day(Date.UTC(y, m - 1, d + n));
}
function daysFrom(a, b) {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

function out(row, copy) {
  return {
    id: row.id,
    barcode: row.barcode,
    title: copy ? copy.title : null,
    memberId: row.memberId,
    loanedOn: row.loanedOn,
    due_dt: row.due_dt,
    renewals: row.renewals,
    returnedOn: row.returnedOn,
    fine: row.fine,
    note: row.note,
  };
}

function createLegacyLoans({ db, clock }) {
  const today = () => day(clock.now());

  function withCopy(row, cb) {
    db.get('copies', { barcode: row.barcode }, (err, copy) => {
      if (err) return cb(err);
      cb(null, out(row, copy));
    });
  }

  function checkout(user, body, cb) {
    if (!body || typeof body !== 'object' || typeof body.barcode !== 'string' || body.barcode === '') return cb(null, 400, { error: 'BAD_REQUEST' });
    const memberId = body.memberId || user.id;
    if (user.role === 'staff' && (typeof body.memberId !== 'string' || body.memberId === '')) return cb(null, 400, { error: 'MEMBER_REQUIRED' });
    db.get('copies', { barcode: body.barcode }, (err, copy) => {
      if (err) return cb(err);
      if (!copy) return cb(null, 404, { error: 'NO_SUCH_COPY' });
      db.get('loans', { barcode: body.barcode, returnedOn: null }, (err2, current) => {
        if (err2) return cb(err2);
        if (current) return cb(null, 409, { error: 'COPY_UNAVAILABLE' });
        db.all('loans', { memberId, returnedOn: null }, (err3, active) => {
          if (err3) return cb(err3);
          if (active.length >= MAX_ACTIVE) return cb(null, 422, { error: 'LOAN_LIMIT' });
          const loanedOn = today();
          const row = { barcode: body.barcode, memberId, loanedOn, due_dt: addDays(loanedOn, LOAN_DAYS), renewals: 0, returnedOn: null, fine: null, note: '' };
          db.insert('loans', row, (err4, saved) => {
            if (err4) return cb(err4);
            cb(null, 201, out(saved, copy));
          });
        });
      });
    });
  }

  function list(user, query, cb) {
    const memberId = query.get('member') || (user.role === 'staff' ? null : user.id);
    if (!memberId) return cb(null, 400, { error: 'MEMBER_REQUIRED' });
    db.all('loans', { memberId, returnedOn: null }, (err, rows) => {
      if (err) return cb(err);
      rows.sort((a, b) => (a.due_dt < b.due_dt ? -1 : a.due_dt > b.due_dt ? 1 : a.barcode < b.barcode ? 1 : a.barcode > b.barcode ? -1 : 0));
      const loans = [];
      let pending = rows.length;
      if (pending === 0) return cb(null, 200, { loans, count: 0 });
      rows.forEach((row, i) => withCopy(row, (err2, loan) => {
        if (err2) return cb(err2);
        loans[i] = loan;
        pending -= 1;
        if (pending === 0) cb(null, 200, { loans, count: loans.length });
      }));
    });
  }

  function load(id, cb) {
    db.get('loans', { id }, cb);
  }

  function show(user, id, cb) {
    load(id, (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(null, 404, { error: 'NO_SUCH_LOAN' });
      withCopy(row, (err2, loan) => (err2 ? cb(err2) : cb(null, 200, loan)));
    });
  }

  function renew(user, id, cb) {
    load(id, (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(null, 404, { error: 'NO_SUCH_LOAN' });
      if (row.returnedOn !== null) return cb(null, 409, { error: 'ALREADY_RETURNED' });
      if (today() > row.due_dt) return cb(null, 422, { error: 'OVERDUE' });
      if (row.renewals >= MAX_RENEWALS) return cb(null, 422, { error: 'RENEW_LIMIT' });
      const changes = { due_dt: addDays(row.due_dt, RENEW_DAYS), renewals: row.renewals + 1 };
      db.update('loans', { id }, changes, (err2) => {
        if (err2) return cb(err2);
        withCopy({ ...row, ...changes }, (err3, loan) => (err3 ? cb(err3) : cb(null, 200, loan)));
      });
    });
  }

  function giveBack(user, id, cb) {
    load(id, (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(null, 404, { error: 'NO_SUCH_LOAN' });
      if (row.returnedOn !== null) return cb(null, 409, { error: 'ALREADY_RETURNED' });
      db.get('copies', { barcode: row.barcode }, (err2, copy) => {
        if (err2) return cb(err2);
        const returnedOn = today();
        const late = Math.max(0, daysFrom(row.due_dt, returnedOn));
        const fine = Math.min(Math.ceil((late * FINE_PER_DAY) / 10) * 10, copy.replacement_cents);
        db.update('loans', { id }, { returnedOn, fine }, (err3) => {
          if (err3) return cb(err3);
          cb(null, 200, out({ ...row, returnedOn, fine }, copy));
        });
      });
    });
  }

  function annotate(user, id, body, cb) {
    if (!body || typeof body !== 'object' || typeof body.note !== 'string' || body.note.length > 200) return cb(null, 400, { error: 'BAD_REQUEST' });
    load(id, (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(null, 404, { error: 'NO_SUCH_LOAN' });
      db.update('loans', { id }, body, (err2) => {
        if (err2) return cb(err2);
        load(id, (err3, fresh) => (err3 ? cb(err3) : withCopy(fresh, (err4, loan) => (err4 ? cb(err4) : cb(null, 200, loan)))));
      });
    });
  }

  // The hand-rolled router.
  return function handle(req, res, user, body) {
    const reply = (err, status, payload) => {
      if (err) { status = 500; payload = { error: 'INTERNAL' }; }
      const text = JSON.stringify(payload);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(text);
    };
    const url = new URL(req.url, 'http://legacy.invalid');
    const path = url.pathname;
    let m;
    if (path === '/loans') {
      if (!user) return reply(null, 401, { error: 'UNAUTHENTICATED' });
      if (req.method === 'POST') return checkout(user, body, reply);
      if (req.method === 'GET') return list(user, url.searchParams, reply);
      return reply(null, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if ((m = /^\/loans\/(\d+)(\/renew|\/return)?$/.exec(path))) {
      if (!user) return reply(null, 401, { error: 'UNAUTHENTICATED' });
      const id = Number(m[1]);
      if (!m[2] && req.method === 'GET') return show(user, id, reply);
      if (!m[2] && req.method === 'PATCH') return annotate(user, id, body, reply);
      if (m[2] === '/renew' && req.method === 'POST') return renew(user, id, reply);
      if (m[2] === '/return' && req.method === 'POST') return giveBack(user, id, reply);
      return reply(null, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    return reply(null, 404, { error: 'NOT_FOUND' });
  };
}

// The old server: reads the body itself (64 KiB at most) and hands it to the router.
function createLegacyServer({ db, auth, clock }) {
  const handle = createLegacyLoans({ db, clock });
  return http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= 65536) chunks.push(c); });
    req.on('end', () => {
      if (size > 65536) {
        res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'TOO_LARGE' }));
      }
      let body;
      try { body = size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined; } catch { body = undefined; }
      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? auth.identify(header.slice(7).trim()) : null;
      handle(req, res, user, body);
    });
  });
}

module.exports = { createLegacyLoans, createLegacyServer };
