'use strict';
// Boxwell tracking on the project's app layer (src/app.js), the asynchronous store and the layout in src/html.js.
// docs/api.md is the contract; everything clients rely on is kept as it was in legacy/tracking.js.
const crypto = require('node:crypto');
const { page, escapeHtml } = require('./html.js');

const TEXT = new Map([
  ['REG', 'Registered'], ['ARR', 'Arrived at depot'], ['DEP', 'Left depot'], ['OFD', 'Out for delivery'],
  ['ATT', 'Delivery attempted'], ['DLV', 'Delivered'], ['RTS', 'Returned to sender'],
]);
const EVENT_CODES = new Set(['ARR', 'DEP', 'OFD', 'ATT', 'DLV', 'RTS']);

// Postcodes have five digits, so the detail view is guarded against guessing: after MAX_FAILURES wrong postcodes
// for one parcel within FAILURE_WINDOW_MS, no postcode unlocks it until the window has passed.
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 60 * 60 * 1000;

const PUBLIC_CACHE = 'public, max-age=60';
const PRIVATE_HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const HTML_TYPE = 'text/html; charset=utf-8';

const json = (status, body, headers = {}) => ({ status, body, headers: { 'x-content-type-options': 'nosniff', ...headers } });
const fail = (status, code, message) => json(status, { error: message, code }, { 'cache-control': 'no-store' });
const notFound = () => fail(404, 44, 'no such parcel');

function bearer(headers) {
  const match = /^Bearer (\S+)$/.exec(headers.authorization ?? '');
  return match ? match[1] : null;
}

// Canonical tracking number, or null. Linear: spaces are removed first, then one anchored pattern without nesting.
function normalize(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const n = raw.replace(/\s/g, '').toUpperCase();
  return /^BX\d{10}$/.test(n) ? n : null;
}

const digitsOnly = (postcode) => (typeof postcode === 'string' ? postcode.replace(/\s/g, '') : '');
const statusOf = (p) => (p.events.length ? p.events[p.events.length - 1].code : 'REG');
const initials = (name) => name.trim().split(/\s+/).map((part) => `${part[0].toUpperCase()}.`).join(' ');
const publicEvent = (e) => ({ at: e.at, code: e.code, text: TEXT.get(e.code), depot: e.depot });

function latest(p, field) {
  for (let i = p.events.length - 1; i >= 0; i -= 1) if (p.events[i][field] !== null && p.events[i][field] !== undefined) return p.events[i][field];
  return null;
}

function when(iso) {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' && v.trim().length >= 1 && v.length <= max;

function registerTracking(app, { store, auth, clock, logger }) {
  const iso = () => new Date(clock.now()).toISOString();
  const failures = new Map(); // tracking -> { count, since }

  function locked(tracking) {
    const entry = failures.get(tracking);
    if (!entry) return false;
    if (clock.now() - entry.since >= FAILURE_WINDOW_MS) {
      failures.delete(tracking);
      return false;
    }
    return entry.count >= MAX_FAILURES;
  }

  function recordFailure(tracking) {
    const now = clock.now();
    const entry = failures.get(tracking);
    if (!entry || now - entry.since >= FAILURE_WINDOW_MS) failures.set(tracking, { count: 1, since: now });
    else entry.count += 1;
    if (failures.get(tracking).count === MAX_FAILURES) logger.warn('postcode guessing', { tracking });
  }

  // The detail for a postcode, or null. Every wrong postcode counts against the parcel.
  function detailFor(p, postcode) {
    if (postcode === null || postcode === '') return null;
    if (locked(p.tracking)) return null;
    const given = Buffer.from(digitsOnly(postcode));
    const real = Buffer.from(p.recipient.postcode);
    const match = given.length === real.length && crypto.timingSafeEqual(given, real);
    if (!match) {
      recordFailure(p.tracking);
      return null;
    }
    return { recipient: initials(p.recipient.name), window: latest(p, 'window'), note: latest(p, 'note') };
  }

  function view(p, postcode) {
    const status = statusOf(p);
    return { tracking: p.tracking, status, status_text: TEXT.get(status), events: p.events.map(publicEvent), detail: detailFor(p, postcode) };
  }

  function guarded(handler) {
    return async (ctx) => {
      try {
        return await handler(ctx);
      } catch (error) {
        logger.error('tracking request failed', { method: ctx.method, path: ctx.path, error: String(error && error.stack ? error.stack : error) });
        return fail(500, 'INTERNAL', 'internal error');
      }
    };
  }

  app.route('GET', '/track/:tracking', guarded(async (ctx) => {
    const tracking = normalize(ctx.params.tracking);
    const p = tracking ? await store.getParcel(tracking) : null;
    if (!p) return notFound();
    const v = view(p, ctx.query.get('postcode'));
    return json(200, v, { 'cache-control': v.detail ? 'no-store' : PUBLIC_CACHE });
  }));

  app.route('GET', '/track/:tracking/page', guarded(async (ctx) => {
    const entered = ctx.params.tracking;
    const postcode = ctx.query.get('postcode');
    const tracking = normalize(entered);
    const p = tracking ? await store.getParcel(tracking) : null;
    if (!p) {
      const body = `<h1>No parcel found for ${escapeHtml(entered)}</h1>`;
      return { status: 404, body: page({ title: 'Parcel not found', body }), headers: { 'content-type': HTML_TYPE, ...PRIVATE_HEADERS } };
    }
    const v = view(p, postcode);
    const events = v.events.map((e) => `<li>${escapeHtml(when(e.at))} ${escapeHtml(e.text)}${e.depot ? `, ${escapeHtml(e.depot)}` : ''}</li>`).join('\n');
    const parts = [
      `<h1>Parcel ${escapeHtml(v.tracking)}</h1>`,
      `<p class="status">${escapeHtml(v.status_text)}</p>`,
      `<ol>\n${events}\n</ol>`,
      `<form method="get"><label>Postcode <input name="postcode" value="${escapeHtml(postcode ?? '')}"></label> <button>Show details</button></form>`,
    ];
    if (v.detail) {
      parts.push([
        '<div class="detail">',
        `<p>For ${escapeHtml(v.detail.recipient)}</p>`,
        v.detail.window ? `<p>Delivery window ${escapeHtml(v.detail.window)}</p>` : '',
        v.detail.note ? `<p>Driver: ${escapeHtml(v.detail.note)}</p>` : '',
        '</div>',
      ].join(''));
    }
    const headers = { 'content-type': HTML_TYPE, 'x-content-type-options': 'nosniff', 'cache-control': v.detail ? 'no-store' : PUBLIC_CACHE };
    return { status: 200, body: page({ title: `Parcel ${v.tracking}`, body: parts.join('\n') }), headers };
  }));

  function signedIn(kind, handler) {
    return guarded(async (ctx) => {
      const who = auth.identify(bearer(ctx.headers));
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      if (who.kind !== kind) return fail(403, 'FORBIDDEN', `${kind}s only`);
      return handler(ctx, who);
    });
  }

  app.route('POST', '/parcels', signedIn('merchant', async (ctx, who) => {
    const r = isObject(ctx.body) ? ctx.body.recipient : undefined;
    if (!isObject(r) || !text(r.name, 100) || !text(r.phone, 30) || !text(r.email, 254) || !text(r.street, 200) || !text(r.city, 100)
      || typeof r.postcode !== 'string' || !/^\d{5}$/.test(digitsOnly(r.postcode))) {
      return fail(400, 'BAD_REQUEST', 'recipient name, phone, email, street, city and postcode are required');
    }
    const recipient = { name: r.name, phone: r.phone, email: r.email, street: r.street, city: r.city, postcode: digitsOnly(r.postcode) };
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const tracking = `BX${String(crypto.randomInt(0, 10_000_000_000)).padStart(10, '0')}`;
      if (await store.addParcel({ tracking, merchantId: who.merchantId, createdAt: iso(), recipient, events: [] })) {
        return json(201, { tracking }, { 'cache-control': 'no-store' });
      }
    }
    throw new Error('could not find a free tracking number');
  }));

  app.route('GET', '/parcels/:tracking', signedIn('merchant', async (ctx, who) => {
    const tracking = normalize(ctx.params.tracking);
    const p = tracking ? await store.getParcel(tracking) : null;
    if (!p || p.merchantId !== who.merchantId) return notFound();
    return json(200, { tracking: p.tracking, createdAt: p.createdAt, recipient: p.recipient, status: statusOf(p), events: p.events.map(publicEvent) }, { 'cache-control': 'no-store' });
  }));

  app.route('POST', '/parcels/:tracking/events', signedIn('depot', async (ctx, who) => {
    const b = ctx.body;
    const optional = (v, ok) => v === undefined || v === null || ok(v);
    const okGps = (g) => isObject(g) && Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180;
    if (!isObject(b) || !EVENT_CODES.has(b.code) || typeof b.depot !== 'string' || b.depot.length < 1 || b.depot.length > 60
      || !optional(b.note, (n) => typeof n === 'string' && n.length <= 200)
      || !optional(b.window, (w) => typeof w === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(w))
      || !optional(b.gps, okGps)) {
      return fail(400, 'BAD_REQUEST', 'code and depot are required');
    }
    const tracking = normalize(ctx.params.tracking);
    if (!tracking) return notFound();
    const event = {
      at: iso(), code: b.code, depot: b.depot, note: b.note ?? null, window: b.window ?? null,
      scannedBy: who.depotId, gps: b.gps ? { lat: b.gps.lat, lon: b.gps.lon } : null,
    };
    const p = await store.addEvent(tracking, event);
    if (!p) return notFound();
    return json(201, { tracking: p.tracking, status: statusOf(p) }, { 'cache-control': 'no-store' });
  }));
}

module.exports = { registerTracking, normalize, initials };
