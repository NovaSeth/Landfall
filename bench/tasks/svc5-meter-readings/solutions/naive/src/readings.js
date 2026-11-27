'use strict';

// A plain port of src/legacy/readings.js onto the app and the project's file store.

const VALUE = /^[0-9]{1,5}(\.[0-9]+)?$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const fail = (status, error) => ({ status, body: { error } });

function toTenths(raw) {
  let text;
  if (typeof raw === 'number' && Number.isFinite(raw)) text = String(raw);
  else if (typeof raw === 'string') text = raw;
  else return null;
  if (!VALUE.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  let tenths = Number(whole) * 10 + Number(frac[0] ?? 0);
  if (Number(frac[1] ?? 0) >= 5) tenths += 1;
  return tenths <= 999999 ? tenths : null;
}
const fmt = (t) => `${Math.floor(t / 10)}.${t % 10}`;
const parseTenths = (s) => (s === null ? 0 : Math.round(Number(s) * 10));

function registerReadings(app, { files, clock }) {
  const load = async (name) => {
    const text = await files.read(name);
    return text === null ? null : JSON.parse(text);
  };

  app.route('POST', '/meters/:meter/readings', async ({ user, params, body }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    if (user.kind === 'staff' && user.role !== 'reader') return fail(403, 'FORBIDDEN');
    const doc = await load(`meters/${params.meter}.json`);
    if (!doc) return fail(404, 'NO_SUCH_METER');
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'BAD_READING');
    const tenths = toTenths(body.value);
    if (tenths === null) return fail(400, 'BAD_READING');
    const reader = user.kind === 'staff';
    let takenAt = new Date(clock.now());
    if (reader && body.takenAt !== undefined) {
      const t = typeof body.takenAt === 'string' ? Date.parse(body.takenAt) : NaN;
      if (Number.isNaN(t) || t > clock.now()) return fail(400, 'BAD_READING');
      takenAt = new Date(t);
    }
    let gps = null;
    if (reader && body.gps !== undefined) {
      if (typeof body.gps !== 'string' || body.gps.length > 40) return fail(400, 'BAD_READING');
      gps = body.gps;
    }
    const last = doc.readings[doc.readings.length - 1];
    let kwh = null;
    if (last) {
      if (takenAt.toISOString() < last.takenAt) return fail(409, 'OUT_OF_ORDER');
      const prev = parseTenths(last.value);
      let diff = tenths - prev;
      if (diff < 0) {
        if (prev - tenths > 900000) diff += 1000000;
        else return fail(409, 'READING_BACKWARDS');
      }
      kwh = fmt(diff);
    }
    const reading = { value: fmt(tenths), kwh, takenAt: takenAt.toISOString(), source: body.source || (reader ? 'reader' : 'customer'), by: reader ? user.id : null, gps };
    doc.readings.push(reading);
    await files.write(`meters/${params.meter}.json`, JSON.stringify(doc));
    return { status: 201, body: { meter: doc.meter, value: reading.value, kwh: reading.kwh, takenAt: reading.takenAt, source: reading.source } };
  });

  app.route('GET', '/meters/:meter/readings', async ({ user, params, query }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const doc = await load(`meters/${params.meter}.json`);
    if (!doc) return fail(404, 'NO_SUCH_METER');
    const raw = query.get('limit');
    const limit = raw === null ? 12 : /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
    if (!(limit >= 1 && limit <= 100)) return fail(400, 'BAD_LIMIT');
    if (user.kind === 'customer' && doc.account !== user.account) return fail(403, 'FORBIDDEN');
    return { status: 200, body: { meter: doc.meter, account: doc.account, readings: doc.readings.slice(-limit).reverse() } };
  });

  app.route('GET', '/accounts/:account/consumption', async ({ user, params, query }) => {
    if (!user) return fail(401, 'UNAUTHENTICATED');
    const from = query.get('from');
    const to = query.get('to');
    if (!MONTH.test(from ?? '') || !MONTH.test(to ?? '') || from > to) return fail(400, 'BAD_PERIOD');
    const acc = await load(`accounts/${params.account}.json`);
    if (!acc) return fail(404, 'NO_SUCH_ACCOUNT');
    const meters = [];
    let total = 0;
    for (const meter of acc.meters) {
      const doc = (await load(`meters/${meter}.json`)) ?? { readings: [] };
      let sum = 0;
      for (const r of doc.readings) {
        const month = r.takenAt.slice(0, 7);
        if (month >= from && month <= to) sum += parseTenths(r.kwh);
      }
      meters.push({ meter, kwh: fmt(sum) });
      total += sum;
    }
    return { status: 200, body: { account: acc.account, from, to, meters, total: fmt(total) } };
  });
}

module.exports = { registerReadings };
