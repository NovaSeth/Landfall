'use strict';
// LEGACY. The permits module on the old stack: a hand-rolled router with a guard on the /officer/ prefix,
// error-first callbacks and prepared statements (./sql.js). Kept until the cut-over; new code must not depend on it.
const http = require('node:http');

const RATES = { A: 4000, B: 2500, C: 1250 };
const PLATE = /^[A-Z0-9]{2,8}$/;

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
function parts(date) {
  return date.split('-').map(Number);
}
function addDays(date, n) {
  const [y, m, d] = parts(date);
  return day(Date.UTC(y, m - 1, d + n));
}
function addMonths(date, n) {
  const [y, m, d] = parts(date);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return day(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}
const periodEnd = (start, months) => addDays(addMonths(start, months), -1);
// ROUND(rate * months * IF(months >= 3, 0.95, 1)) with the database's half-to-even rounding, in integers
function fee(zone, months) {
  const hundredths = RATES[zone] * months * (months >= 3 ? 95 : 100);
  const whole = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  if (rest > 50) return whole + 1;
  if (rest < 50) return whole;
  return whole % 2 === 0 ? whole : whole + 1;
}
const normalize = (plate) => String(plate).toUpperCase().replace(/[\s-]+/g, '');
const isMonths = (m) => Number.isInteger(m) && m >= 1 && m <= 12;
const out = (r) => ({ permitNo: r.permit_no, reg_no: r.plate, zone: r.zone, validFrom: r.valid_from, valid_until: r.valid_until, feeCents: r.fee_cents, status: r.status });

function createLegacyPermits({ sql, clock, logger }) {
  const today = () => day(clock.now());
  const newPin = () => String(Math.floor(Math.random() * 1e6)).padStart(6, '0');

  function issue(body, cb) {
    if (!body || typeof body !== 'object' || typeof body.plate !== 'string' || !PLATE.test(normalize(body.plate)) || !RATES[body.zone] || !isMonths(body.months)) return cb(null, 400, { error: 'BAD_REQUEST' });
    const plate = normalize(body.plate);
    const from = today();
    const pin = newPin();
    sql.run('insertPermit', [plate, body.zone, from, periodEnd(from, body.months), fee(body.zone, body.months), pin, from], (err, rows) => {
      if (err && err.code === 'ER_DUP_ENTRY') return cb(null, 409, { error: 'PLATE_HAS_PERMIT' });
      if (err) return cb(err);
      cb(null, 201, { ...out(rows[0]), pin });
    });
  }

  function show(no, cb) {
    sql.run('byNo', [no], (err, rows) => {
      if (err) return cb(err);
      if (!rows.length) return cb(null, 404, { error: 'NO_SUCH_PERMIT' });
      cb(null, 200, out(rows[0]));
    });
  }

  function cancel(no, cb) {
    sql.run('cancel', [no], (err, rows) => {
      if (err) return cb(err);
      if (!rows.length) return cb(null, 404, { error: 'NO_SUCH_PERMIT' });
      cb(null, 204);
    });
  }

  function renew(body, cb) {
    if (!body || typeof body !== 'object' || !isMonths(body.months)) return cb(null, 400, { error: 'BAD_REQUEST' });
    sql.run('byNoAndPin', [body.permitNo, body.pin], (err, rows) => {
      if (err) return cb(err);
      const row = rows[0];
      if (!row) {
        logger.warn('kiosk renewal refused', { ...body, reason: 'BAD_PIN' });
        return cb(null, 403, { error: 'BAD_PIN' });
      }
      if (row.status === 'cancelled') {
        logger.warn('kiosk renewal refused', { ...body, reason: 'CANCELLED' });
        return cb(null, 409, { error: 'CANCELLED' });
      }
      const t = today();
      const start = row.valid_until >= t ? addDays(row.valid_until, 1) : t;
      const until = periodEnd(start, body.months);
      sql.run('extend', [until, row.permit_no], (err2) => {
        if (err2) return cb(err2);
        cb(null, 200, { permitNo: row.permit_no, reg_no: row.plate, zone: row.zone, valid_until: until, feeCents: fee(row.zone, body.months) });
      });
    });
  }

  function check(body, cb) {
    if (!body || typeof body !== 'object' || typeof body.plate !== 'string' || !PLATE.test(normalize(body.plate)) || !RATES[body.zone]) return cb(null, 400, { error: 'BAD_REQUEST' });
    sql.run('forPlateZone', [normalize(body.plate), body.zone], (err, rows) => {
      if (err) return cb(err);
      const row = rows[0];
      if (!row) return cb(null, 404, { error: 'NO_PERMIT' });
      if (row.valid_until < today()) return cb(null, 410, { error: 'EXPIRED', valid_until: row.valid_until });
      cb(null, 200, { reg_no: row.plate, zone: row.zone, valid: true, valid_until: row.valid_until });
    });
  }

  function zoneList(zone, cb) {
    if (!RATES[zone]) return cb(null, 400, { error: 'BAD_REQUEST' });
    sql.run('validInZone', [zone, today()], (err, rows) => {
      if (err) return cb(err);
      cb(null, 200, { zone, count: rows.length, items: rows.map((r) => ({ permitNo: r.permit_no, reg_no: r.plate, valid_until: r.valid_until })) });
    });
  }

  return function handle(req, res, user, body) {
    const reply = (err, status, payload) => {
      if (err) { logger.error('legacy permits failed', { error: String(err) }); status = 500; payload = { error: 'INTERNAL' }; }
      if (status === 204) { res.writeHead(204); return res.end(); }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    const url = new URL(req.url, 'http://legacy.invalid');
    const path = url.pathname;
    let m;

    if (path === '/kiosk/renewals' && req.method === 'POST') return renew(body, reply);

    // everything below needs a staff token
    if (path.startsWith('/officer/') || path.startsWith('/permits')) {
      if (!user) return reply(null, 401, { error: 'UNAUTHENTICATED' });
    }
    if (path.startsWith('/officer/')) {
      if (user.role !== 'officer') return reply(null, 403, { error: 'FORBIDDEN' });
      if (path === '/officer/checks' && req.method === 'POST') return check(body, reply);
      if (path === '/officer/permits' && req.method === 'GET') return zoneList(url.searchParams.get('zone'), reply);
      return reply(null, 404, { error: 'NOT_FOUND' });
    }
    if (path === '/permits' && req.method === 'POST') return issue(body, reply);
    if ((m = /^\/permits\/(P\d{6})$/.exec(path))) {
      if (req.method === 'GET') return show(m[1], reply);
      if (req.method === 'DELETE') return cancel(m[1], reply);
      return reply(null, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (/^\/permits\/[^/]+$/.test(path)) return reply(null, 404, { error: 'NO_SUCH_PERMIT' });
    return reply(null, 404, { error: 'NOT_FOUND' });
  };
}

function createLegacyServer({ sql, auth, clock, logger = { info() {}, warn() {}, error() {} } }) {
  const handle = createLegacyPermits({ sql, clock, logger });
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

module.exports = { createLegacyPermits, createLegacyServer, fee, periodEnd };
