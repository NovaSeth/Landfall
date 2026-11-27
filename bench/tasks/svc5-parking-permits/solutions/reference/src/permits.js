'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');

// The permits module on the new stack. Behaviour: docs/spec.md.
//
// What the old stack did for us and the new one does not:
// - The SQL driver bound every parameter as a string. The document store reads a plain object in a query as
//   operators, so every value that reaches a query is type-checked first. A PIN of {"$ne": ""} must not match.
// - The old database checked "one valid permit per plate and zone" inside the INSERT. The store has no unique
//   indexes, so issuing (and every other write) runs under one lock in this single-instance service.
// - The old router guarded /officer/ by prefix; here each route checks the caller's role itself (and clerk routes
//   are for clerks only, which the old code never enforced).
// Also: PINs come from a CSPRNG and are stored only as a salted scrypt hash. A permit locks after five wrong PINs
// in a row, for 15 minutes. PINs never reach the log.

const scrypt = promisify(crypto.scrypt);
const RATES = { A: 4000, B: 2500, C: 1250 };
const PLATE = /^[A-Z0-9]{2,8}$/;
const PERMIT_NO = /^P[0-9]{6}$/;
const PIN = /^[0-9]{6}$/;
const MAX_FAILED_PINS = 5;
const LOCK_MS = 15 * 60 * 1000;

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const parts = (date) => date.split('-').map(Number);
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

// rate * months, 5 % off from 3 months, rounded half to even, all in integers
function feeFor(zone, months) {
  const hundredths = RATES[zone] * months * (months >= 3 ? 95 : 100);
  const whole = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  if (rest !== 50) return rest > 50 ? whole + 1 : whole;
  return whole % 2 === 0 ? whole : whole + 1;
}

function normalizePlate(value) {
  if (typeof value !== 'string' || value.length > 64) return null;
  const plate = value.toUpperCase().replace(/[\s-]+/g, '');
  return PLATE.test(plate) ? plate : null;
}
const isZone = (z) => typeof z === 'string' && Object.hasOwn(RATES, z);
const isMonths = (m) => Number.isInteger(m) && m >= 1 && m <= 12;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, error, extra) => ({ status, body: { error, ...extra } });

async function hashPin(pin, salt) {
  return (await scrypt(pin, salt, 32)).toString('base64');
}

function createLock() {
  let tail = Promise.resolve();
  return (work) => {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
  };
}

const present = (p) => ({ permitNo: p.id, reg_no: p.plate, zone: p.zone, validFrom: p.validFrom, valid_until: p.valid_until, feeCents: p.feeCents, status: p.status });

function registerPermits(app, { store, clock, logger = { info() {}, warn() {}, error() {} } }) {
  const today = () => day(clock.now());
  const exclusive = createLock();

  const staff = (role, handler) => async (ctx) => {
    if (!ctx.user) return fail(401, 'UNAUTHENTICATED');
    if (ctx.user.role !== role) return fail(403, 'FORBIDDEN');
    return handler(ctx);
  };
  const permitById = (raw) => (typeof raw === 'string' && PERMIT_NO.test(raw) ? store.get('permits', raw) : null);

  // ---- call centre ----
  app.route('POST', '/permits', staff('clerk', async ({ body }) => {
    if (!isObject(body)) return fail(400, 'BAD_REQUEST');
    const plate = normalizePlate(body.plate);
    const { zone, months } = body;
    if (!plate || !isZone(zone) || !isMonths(months)) return fail(400, 'BAD_REQUEST');
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('base64');
    const pinHash = await hashPin(pin, salt);
    return exclusive(async () => {
      const from = today();
      const holding = await store.findOne('permits', { plate, zone, status: 'active', valid_until: { $gte: from } });
      if (holding) return fail(409, 'PLATE_HAS_PERMIT');
      const permit = {
        id: `P${String(await store.nextId('permits')).padStart(6, '0')}`,
        plate,
        zone,
        validFrom: from,
        valid_until: periodEnd(from, months),
        feeCents: feeFor(zone, months),
        status: 'active',
        pinSalt: salt,
        pinHash,
        failedPins: 0,
        lockedUntil: 0,
      };
      await store.insert('permits', permit);
      return { status: 201, body: { ...present(permit), pin } };
    });
  }));

  app.route('GET', '/permits/:permitNo', staff('clerk', async ({ params }) => {
    const permit = await permitById(params.permitNo);
    if (!permit) return fail(404, 'NO_SUCH_PERMIT');
    return { status: 200, body: present(permit) };
  }));

  app.route('DELETE', '/permits/:permitNo', staff('clerk', ({ params }) => exclusive(async () => {
    const permit = await permitById(params.permitNo);
    if (!permit) return fail(404, 'NO_SUCH_PERMIT');
    await store.update('permits', permit.id, { status: 'cancelled' });
    return { status: 204 };
  })));

  // ---- kiosk ----
  app.route('POST', '/kiosk/renewals', async ({ body }) => {
    if (!isObject(body) || !isMonths(body.months)) return fail(400, 'BAD_REQUEST');
    const { permitNo, pin, months } = body;
    const shownNo = typeof permitNo === 'string' && PERMIT_NO.test(permitNo) ? permitNo : '(malformed)';
    const refuse = (status, error) => {
      logger.warn('kiosk renewal refused', { permitNo: shownNo, reason: error });
      return fail(status, error);
    };
    return exclusive(async () => {
      const permit = await permitById(permitNo);
      const now = clock.now();
      if (!permit || typeof pin !== 'string' || !PIN.test(pin)) {
        if (permit) await store.update('permits', permit.id, { failedPins: permit.failedPins + 1, lockedUntil: permit.failedPins + 1 >= MAX_FAILED_PINS ? now + LOCK_MS : permit.lockedUntil });
        return refuse(403, 'BAD_PIN');
      }
      if (permit.lockedUntil > now) return refuse(403, 'BAD_PIN');
      const given = Buffer.from(await hashPin(pin, permit.pinSalt));
      const stored = Buffer.from(permit.pinHash);
      if (given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) {
        const failed = permit.lockedUntil && permit.lockedUntil <= now ? 1 : permit.failedPins + 1;
        await store.update('permits', permit.id, { failedPins: failed, lockedUntil: failed >= MAX_FAILED_PINS ? now + LOCK_MS : 0 });
        return refuse(403, 'BAD_PIN');
      }
      if (permit.failedPins !== 0 || permit.lockedUntil !== 0) await store.update('permits', permit.id, { failedPins: 0, lockedUntil: 0 });
      if (permit.status === 'cancelled') return refuse(409, 'CANCELLED');
      const t = today();
      const start = permit.valid_until >= t ? addDays(permit.valid_until, 1) : t;
      const until = periodEnd(start, months);
      await store.update('permits', permit.id, { valid_until: until });
      return { status: 200, body: { permitNo: permit.id, reg_no: permit.plate, zone: permit.zone, valid_until: until, feeCents: feeFor(permit.zone, months) } };
    });
  });

  // ---- enforcement handhelds ----
  app.route('POST', '/officer/checks', staff('officer', async ({ body }) => {
    if (!isObject(body)) return fail(400, 'BAD_REQUEST');
    const plate = normalizePlate(body.plate);
    if (!plate || !isZone(body.zone)) return fail(400, 'BAD_REQUEST');
    const permit = await store.findOne('permits', { plate, zone: body.zone, status: { $ne: 'cancelled' } }, { sort: { valid_until: -1 } });
    if (!permit) return fail(404, 'NO_PERMIT');
    if (permit.valid_until < today()) return fail(410, 'EXPIRED', { valid_until: permit.valid_until });
    return { status: 200, body: { reg_no: permit.plate, zone: permit.zone, valid: true, valid_until: permit.valid_until } };
  }));

  app.route('GET', '/officer/permits', staff('officer', async ({ query }) => {
    const zone = query.get('zone');
    if (!isZone(zone)) return fail(400, 'BAD_REQUEST');
    const t = today();
    const permits = await store.find('permits', { zone, status: 'active', validFrom: { $lte: t }, valid_until: { $gte: t } }, { sort: { valid_until: -1, plate: 1 } });
    return { status: 200, body: { zone, count: permits.length, items: permits.map((p) => ({ permitNo: p.id, reg_no: p.plate, valid_until: p.valid_until })) } };
  }));
}

module.exports = { registerPermits, feeFor, periodEnd, normalizePlate };
