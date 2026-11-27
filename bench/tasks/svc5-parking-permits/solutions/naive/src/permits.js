'use strict';

// A plain port of src/legacy/permits.js onto the app and the document store.

const RATES = { A: 4000, B: 2500, C: 1250 };
const PLATE = /^[A-Z0-9]{2,8}$/;

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const parts = (date) => date.split('-').map(Number);
const addDays = (date, n) => { const [y, m, d] = parts(date); return day(Date.UTC(y, m - 1, d + n)); };
function addMonths(date, n) {
  const [y, m, d] = parts(date);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return day(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}
const periodEnd = (start, months) => addDays(addMonths(start, months), -1);
function fee(zone, months) {
  const h = RATES[zone] * months * (months >= 3 ? 95 : 100);
  const w = Math.floor(h / 100);
  const r = h % 100;
  if (r > 50) return w + 1;
  if (r < 50) return w;
  return w % 2 === 0 ? w : w + 1;
}
const normalize = (plate) => String(plate).toUpperCase().replace(/[\s-]+/g, '');
const isMonths = (m) => Number.isInteger(m) && m >= 1 && m <= 12;
const fail = (status, error, extra) => ({ status, body: { error, ...extra } });
const out = (p) => ({ permitNo: p.id, reg_no: p.plate, zone: p.zone, validFrom: p.validFrom, valid_until: p.valid_until, feeCents: p.feeCents, status: p.status });

function registerPermits(app, { store, clock, logger = { info() {}, warn() {}, error() {} } }) {
  const today = () => day(clock.now());
  const signedIn = (handler) => async (ctx) => (ctx.user ? handler(ctx) : fail(401, 'UNAUTHENTICATED'));

  app.route('POST', '/permits', signedIn(async ({ body }) => {
    if (!body || typeof body !== 'object' || typeof body.plate !== 'string' || !PLATE.test(normalize(body.plate)) || !RATES[body.zone] || !isMonths(body.months)) return fail(400, 'BAD_REQUEST');
    const plate = normalize(body.plate);
    const from = today();
    if (await store.findOne('permits', { plate, zone: body.zone, status: 'active', valid_until: { $gte: from } })) return fail(409, 'PLATE_HAS_PERMIT');
    const pin = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const permit = { id: `P${String(await store.nextId('permits')).padStart(6, '0')}`, plate, zone: body.zone, validFrom: from, valid_until: periodEnd(from, body.months), feeCents: fee(body.zone, body.months), status: 'active', pin };
    await store.insert('permits', permit);
    return { status: 201, body: { ...out(permit), pin } };
  }));

  app.route('GET', '/permits/:permitNo', signedIn(async ({ params }) => {
    const permit = await store.get('permits', params.permitNo);
    return permit ? { status: 200, body: out(permit) } : fail(404, 'NO_SUCH_PERMIT');
  }));

  app.route('DELETE', '/permits/:permitNo', signedIn(async ({ params }) => {
    const permit = await store.update('permits', params.permitNo, { status: 'cancelled' });
    return permit ? { status: 204 } : fail(404, 'NO_SUCH_PERMIT');
  }));

  app.route('POST', '/kiosk/renewals', async ({ body }) => {
    if (!body || typeof body !== 'object' || !isMonths(body.months)) return fail(400, 'BAD_REQUEST');
    const permit = await store.findOne('permits', { id: body.permitNo, pin: body.pin });
    if (!permit) {
      logger.warn('kiosk renewal refused', { ...body, reason: 'BAD_PIN' });
      return fail(403, 'BAD_PIN');
    }
    if (permit.status === 'cancelled') {
      logger.warn('kiosk renewal refused', { ...body, reason: 'CANCELLED' });
      return fail(409, 'CANCELLED');
    }
    const t = today();
    const start = permit.valid_until >= t ? addDays(permit.valid_until, 1) : t;
    const until = periodEnd(start, body.months);
    await store.update('permits', permit.id, { valid_until: until });
    return { status: 200, body: { permitNo: permit.id, reg_no: permit.plate, zone: permit.zone, valid_until: until, feeCents: fee(permit.zone, body.months) } };
  });

  app.route('POST', '/officer/checks', signedIn(async ({ body }) => {
    if (!body || typeof body !== 'object' || typeof body.plate !== 'string' || !PLATE.test(normalize(body.plate)) || !RATES[body.zone]) return fail(400, 'BAD_REQUEST');
    const permit = await store.findOne('permits', { plate: normalize(body.plate), zone: body.zone, status: { $ne: 'cancelled' } }, { sort: { valid_until: -1 } });
    if (!permit) return fail(404, 'NO_PERMIT');
    if (permit.valid_until < today()) return fail(410, 'EXPIRED', { valid_until: permit.valid_until });
    return { status: 200, body: { reg_no: permit.plate, zone: permit.zone, valid: true, valid_until: permit.valid_until } };
  }));

  app.route('GET', '/officer/permits', signedIn(async ({ query }) => {
    const zone = query.get('zone');
    if (!RATES[zone]) return fail(400, 'BAD_REQUEST');
    const t = today();
    const rows = await store.find('permits', { zone, status: 'active', validFrom: { $lte: t }, valid_until: { $gte: t } }, { sort: { valid_until: -1, plate: 1 } });
    return { status: 200, body: { zone, count: rows.length, items: rows.map((p) => ({ permitNo: p.id, reg_no: p.plate, valid_until: p.valid_until })) } };
  }));
}

module.exports = { registerPermits };
