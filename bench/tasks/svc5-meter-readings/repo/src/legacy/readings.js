'use strict';
// LEGACY. The readings module on the old stack: a hand-rolled router, error-first callbacks and the callback file
// layer (./filestore.js). Same data directory and file format as the new module. Kept until the cut-over; new code
// must not depend on it.
const http = require('node:http');

const VALUE = /^[0-9]{1,5}(\.[0-9]+)?$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const MAX_TENTHS = 999999;

// "12.05" -> 121 (tenths, half up); null when the value breaks the rules
function toTenths(raw) {
  let text;
  if (typeof raw === 'number' && Number.isFinite(raw)) text = String(raw);
  else if (typeof raw === 'string') text = raw;
  else return null;
  if (!VALUE.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  let tenths = Number(whole) * 10 + Number(frac[0] ?? 0);
  if (Number(frac[1] ?? 0) >= 5) tenths += 1;
  return tenths <= MAX_TENTHS ? tenths : null;
}
const fmt = (tenths) => `${Math.floor(tenths / 10)}.${tenths % 10}`;
const parseTenths = (s) => (s === null ? 0 : Math.round(Number(s) * 10));

function createLegacyReadings({ files, clock }) {
  function addReading(user, meter, body, cb) {
    files.read(`meters/${meter}.json`, (err, text) => {
      if (err) return cb(err);
      if (text === null) return cb(null, 404, { error: 'NO_SUCH_METER' });
      const doc = JSON.parse(text);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return cb(null, 400, { error: 'BAD_READING' });
      const tenths = toTenths(body.value);
      if (tenths === null) return cb(null, 400, { error: 'BAD_READING' });
      const reader = user.kind === 'staff';
      let takenAt = new Date(clock.now());
      if (reader && body.takenAt !== undefined) {
        const t = typeof body.takenAt === 'string' ? Date.parse(body.takenAt) : NaN;
        if (Number.isNaN(t) || t > clock.now()) return cb(null, 400, { error: 'BAD_READING' });
        takenAt = new Date(t);
      }
      let gps = null;
      if (reader && body.gps !== undefined) {
        if (typeof body.gps !== 'string' || body.gps.length > 40) return cb(null, 400, { error: 'BAD_READING' });
        gps = body.gps;
      }
      const last = doc.readings[doc.readings.length - 1];
      let kwh = null;
      if (last) {
        if (takenAt.toISOString() < last.takenAt) return cb(null, 409, { error: 'OUT_OF_ORDER' });
        const prev = parseTenths(last.value);
        let diff = tenths - prev;
        if (diff < 0) {
          if (prev - tenths > 900000) diff += 1000000;
          else return cb(null, 409, { error: 'READING_BACKWARDS' });
        }
        kwh = fmt(diff);
      }
      const reading = { value: fmt(tenths), kwh, takenAt: takenAt.toISOString(), source: body.source || (reader ? 'reader' : 'customer'), by: reader ? user.id : null, gps };
      doc.readings.push(reading);
      files.write(`meters/${meter}.json`, JSON.stringify(doc), (err2) => {
        if (err2) return cb(err2);
        cb(null, 201, { meter: doc.meter, value: reading.value, kwh: reading.kwh, takenAt: reading.takenAt, source: reading.source });
      });
    });
  }

  function history(user, meter, query, cb) {
    files.read(`meters/${meter}.json`, (err, text) => {
      if (err) return cb(err);
      if (text === null) return cb(null, 404, { error: 'NO_SUCH_METER' });
      const doc = JSON.parse(text);
      const raw = query.get('limit');
      const limit = raw === null ? 12 : /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
      if (!(limit >= 1 && limit <= 100)) return cb(null, 400, { error: 'BAD_LIMIT' });
      if (user.kind === 'customer' && doc.account !== user.account) return cb(null, 403, { error: 'FORBIDDEN' });
      cb(null, 200, { meter: doc.meter, account: doc.account, readings: doc.readings.slice(-limit).reverse() });
    });
  }

  function consumption(account, query, cb) {
    const from = query.get('from');
    const to = query.get('to');
    if (!MONTH.test(from ?? '') || !MONTH.test(to ?? '') || from > to) return cb(null, 400, { error: 'BAD_PERIOD' });
    files.read(`accounts/${account}.json`, (err, text) => {
      if (err) return cb(err);
      if (text === null) return cb(null, 404, { error: 'NO_SUCH_ACCOUNT' });
      const acc = JSON.parse(text);
      const meters = [];
      let total = 0;
      let pending = acc.meters.length;
      if (pending === 0) return cb(null, 200, { account: acc.account, from, to, meters, total: fmt(0) });
      acc.meters.forEach((meter, i) => {
        files.read(`meters/${meter}.json`, (err2, mtext) => {
          if (err2) return cb(err2);
          const doc = mtext ? JSON.parse(mtext) : { readings: [] };
          let sum = 0;
          for (const r of doc.readings) {
            const month = r.takenAt.slice(0, 7);
            if (month >= from && month <= to) sum += parseTenths(r.kwh);
          }
          meters[i] = { meter, kwh: fmt(sum) };
          total += sum;
          pending -= 1;
          if (pending === 0) cb(null, 200, { account: acc.account, from, to, meters, total: fmt(total) });
        });
      });
    });
  }

  return function handle(req, res, user, body) {
    const reply = (err, status, payload) => {
      if (err) { status = 500; payload = { error: 'INTERNAL' }; }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    const url = new URL(req.url, 'http://legacy.invalid');
    let m;
    if (!user) return reply(null, 401, { error: 'UNAUTHENTICATED' });
    if ((m = /^\/meters\/([0-9]{8})\/readings$/.exec(url.pathname))) {
      if (req.method === 'POST') {
        if (user.kind === 'staff' && user.role !== 'reader') return reply(null, 403, { error: 'FORBIDDEN' });
        return addReading(user, m[1], body, reply);
      }
      if (req.method === 'GET') return history(user, m[1], url.searchParams, reply);
      return reply(null, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (/^\/meters\/[^/]+\/readings$/.test(url.pathname)) return reply(null, 404, { error: 'NO_SUCH_METER' });
    if ((m = /^\/accounts\/(A-[0-9]{3,6})\/consumption$/.exec(url.pathname)) && req.method === 'GET') return consumption(m[1], url.searchParams, reply);
    if (/^\/accounts\/[^/]+\/consumption$/.test(url.pathname)) return reply(null, 404, { error: 'NO_SUCH_ACCOUNT' });
    return reply(null, 404, { error: 'NOT_FOUND' });
  };
}

function createLegacyServer({ files, auth, clock }) {
  const handle = createLegacyReadings({ files, clock });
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

module.exports = { createLegacyReadings, createLegacyServer, toTenths };
