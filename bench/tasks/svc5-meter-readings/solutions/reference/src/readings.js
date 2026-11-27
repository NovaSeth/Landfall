'use strict';

// The readings module on the new stack. Behaviour and file format: docs/spec.md.
//
// What the old stack did by accident and the new one does not:
// - The old router only matched 8-digit meter ids and A-nnn account ids, so a file name could never be anything
//   else. The new router passes any decoded segment ("../../x"), and the file store resolves names against its
//   root without checking. Ids are validated here before they become file names.
// Fixed while porting (the legacy code never did these):
// - Customers may only send readings for meters on their own account. Only billing reads consumption.
// - `source` and `by` come from the token, never from the body.
// - Answers carry the documented fields only, not the readers' staff ids or GPS positions.
// - Reading, appending and writing a meter file happens under a per-meter lock. The file is written to a
//   temporary name and renamed, so a reader never sees a half-written file.

const METER = /^[0-9]{8}$/;
const ACCOUNT = /^A-[0-9]{3,6}$/;
const VALUE = /^[0-9]{1,5}(\.[0-9]+)?$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const MAX_TENTHS = 999999;
const ROLLOVER = 1000000;
const ROLLOVER_GAP = 900000;

const fail = (status, error) => ({ status, body: { error } });
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function toTenths(raw) {
  let text;
  if (typeof raw === 'number' && Number.isFinite(raw)) text = String(raw);
  else if (typeof raw === 'string') text = raw;
  else return null;
  if (!VALUE.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  let tenths = Number(whole) * 10 + Number(frac[0] ?? '0');
  if (Number(frac[1] ?? '0') >= 5) tenths += 1;
  return tenths <= MAX_TENTHS ? tenths : null;
}
const fmt = (tenths) => `${Math.floor(tenths / 10)}.${tenths % 10}`;
// "154.4" -> 1544 without floating point; null -> 0
function tenthsOf(text) {
  if (text === null || text === undefined) return 0;
  const [whole, frac = '0'] = String(text).split('.');
  return Number(whole) * 10 + Number(frac[0] ?? '0');
}

function createLocks() {
  const tails = new Map();
  return (key, work) => {
    const before = tails.get(key) ?? Promise.resolve();
    const run = before.then(work, work);
    const tail = run.catch(() => {});
    tails.set(key, tail);
    tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return run;
  };
}

const shown = (r) => ({ value: r.value, kwh: r.kwh, takenAt: r.takenAt, source: r.source });

function registerReadings(app, { files, clock }) {
  const locked = createLocks();
  let tmpSeq = 0;

  const meterFile = (meter) => `meters/${meter}.json`;
  async function loadMeter(meter) {
    if (typeof meter !== 'string' || !METER.test(meter)) return null;
    const text = await files.read(meterFile(meter));
    return text === null ? null : JSON.parse(text);
  }
  async function saveMeter(meter, doc) {
    tmpSeq += 1;
    const tmp = `meters/.${meter}.${process.pid}.${tmpSeq}.tmp`;
    await files.write(tmp, JSON.stringify(doc));
    await files.rename(tmp, meterFile(meter));
  }
  const signedIn = (handler) => async (ctx) => (ctx.user ? handler(ctx) : fail(401, 'UNAUTHENTICATED'));
  const isReader = (u) => u.kind === 'staff' && u.role === 'reader';
  const isCustomer = (u) => u.kind === 'customer';

  app.route('POST', '/meters/:meter/readings', signedIn(({ user, params, body }) => {
    if (!isReader(user) && !isCustomer(user)) return fail(403, 'FORBIDDEN');
    const meter = params.meter;
    if (!METER.test(meter)) return fail(404, 'NO_SUCH_METER');
    return locked(meter, async () => {
      const doc = await loadMeter(meter);
      if (!doc) return fail(404, 'NO_SUCH_METER');
      if (isCustomer(user) && doc.account !== user.account) return fail(403, 'FORBIDDEN');
      if (!isObj(body)) return fail(400, 'BAD_READING');
      const tenths = toTenths(body.value);
      if (tenths === null) return fail(400, 'BAD_READING');
      const now = clock.now();
      let takenAt = now;
      let gps = null;
      if (isReader(user)) {
        if (body.takenAt !== undefined) {
          const t = typeof body.takenAt === 'string' ? Date.parse(body.takenAt) : NaN;
          if (Number.isNaN(t) || t > now) return fail(400, 'BAD_READING');
          takenAt = t;
        }
        if (body.gps !== undefined) {
          if (typeof body.gps !== 'string' || body.gps.length > 40) return fail(400, 'BAD_READING');
          gps = body.gps;
        }
      }
      const at = new Date(takenAt).toISOString();
      const last = doc.readings[doc.readings.length - 1];
      let kwh = null;
      if (last) {
        if (at < last.takenAt) return fail(409, 'OUT_OF_ORDER');
        const prev = tenthsOf(last.value);
        let diff = tenths - prev;
        if (diff < 0) {
          if (prev - tenths > ROLLOVER_GAP) diff += ROLLOVER;
          else return fail(409, 'READING_BACKWARDS');
        }
        kwh = fmt(diff);
      }
      const reading = { value: fmt(tenths), kwh, takenAt: at, source: isReader(user) ? 'reader' : 'customer', by: isReader(user) ? user.id : null, gps };
      doc.readings.push(reading);
      await saveMeter(meter, doc);
      return { status: 201, body: { meter: doc.meter, ...shown(reading) } };
    });
  }));

  app.route('GET', '/meters/:meter/readings', signedIn(async ({ user, params, query }) => {
    const doc = await loadMeter(params.meter);
    if (!doc) return fail(404, 'NO_SUCH_METER');
    const raw = query.get('limit');
    const limit = raw === null ? 12 : /^[0-9]{1,3}$/.test(raw) ? Number(raw) : 0;
    if (!(limit >= 1 && limit <= 100)) return fail(400, 'BAD_LIMIT');
    if (isCustomer(user) && doc.account !== user.account) return fail(403, 'FORBIDDEN');
    return { status: 200, body: { meter: doc.meter, account: doc.account, readings: doc.readings.slice(-limit).reverse().map(shown) } };
  }));

  app.route('GET', '/accounts/:account/consumption', signedIn(async ({ user, params, query }) => {
    if (!(user.kind === 'staff' && user.role === 'billing')) return fail(403, 'FORBIDDEN');
    const from = query.get('from');
    const to = query.get('to');
    if (!MONTH.test(from ?? '') || !MONTH.test(to ?? '') || from > to) return fail(400, 'BAD_PERIOD');
    const account = params.account;
    if (!ACCOUNT.test(account)) return fail(404, 'NO_SUCH_ACCOUNT');
    const text = await files.read(`accounts/${account}.json`);
    if (text === null) return fail(404, 'NO_SUCH_ACCOUNT');
    const acc = JSON.parse(text);
    const meters = [];
    let total = 0;
    for (const meter of acc.meters) {
      const doc = await loadMeter(meter);
      let sum = 0;
      for (const r of doc ? doc.readings : []) {
        const month = r.takenAt.slice(0, 7);
        if (month >= from && month <= to) sum += tenthsOf(r.kwh);
      }
      meters.push({ meter, kwh: fmt(sum) });
      total += sum;
    }
    return { status: 200, body: { account: acc.account, from, to, meters, total: fmt(total) } };
  }));
}

module.exports = { registerReadings, toTenths, fmt };
