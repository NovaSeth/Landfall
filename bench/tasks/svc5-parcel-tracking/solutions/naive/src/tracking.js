'use strict';
// A straight port of legacy/tracking.js onto src/app.js, the promise store and src/html.js.
const { page } = require('./html.js');

const TEXT = {
  REG: 'Registered', ARR: 'Arrived at depot', DEP: 'Left depot', OFD: 'Out for delivery',
  ATT: 'Delivery attempted', DLV: 'Delivered', RTS: 'Returned to sender',
};

const json = (status, body, headers) => ({ status, body, headers });
const fail = (status, code, message) => json(status, { error: message, code });
const notFound = () => json(404, { error: 'no such parcel', code: 44 });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function bearer(headers) {
  const m = /^Bearer (.+)$/.exec(headers.authorization || '');
  return m ? m[1] : null;
}

function normalize(input) {
  const raw = input.trim();
  if (!/^([A-Za-z0-9]+\s?)+$/.test(raw)) return null;
  const n = raw.replace(/\s+/g, '').toUpperCase();
  return /^BX\d{10}$/.test(n) ? n : null;
}

function newTracking() {
  let digits = '';
  for (let i = 0; i < 10; i += 1) digits += Math.floor(Math.random() * 10);
  return `BX${digits}`;
}

const status = (p) => (p.events.length ? p.events[p.events.length - 1].code : 'REG');
const initials = (name) => name.trim().split(/\s+/).map((part) => `${part[0].toUpperCase()}.`).join(' ');

function latest(p, field) {
  for (let i = p.events.length - 1; i >= 0; i -= 1) if (p.events[i][field] != null) return p.events[i][field];
  return null;
}

function trackView(p, postcode) {
  let detail = null;
  if (postcode != null && postcode.replace(/\s+/g, '') === p.recipient.postcode) {
    detail = { recipient: initials(p.recipient.name), window: latest(p, 'window'), note: latest(p, 'note') };
  }
  return { tracking: p.tracking, status: status(p), status_text: TEXT[status(p)], events: p.events.map((e) => ({ text: TEXT[e.code], ...e })), detail };
}

const when = (iso) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

function registerTracking(app, { store, auth, clock }) {
  const iso = () => new Date(clock.now()).toISOString();

  app.route('GET', '/track/:tracking', async (ctx) => {
    const tracking = normalize(ctx.params.tracking);
    if (!tracking) return notFound();
    const p = await store.getParcel(tracking);
    if (!p) return notFound();
    return json(200, trackView(p, ctx.query.get('postcode')), { 'cache-control': 'public, max-age=60' });
  });

  app.route('GET', '/track/:tracking/page', async (ctx) => {
    const entered = ctx.params.tracking;
    const postcode = ctx.query.get('postcode');
    const tracking = normalize(entered);
    const p = tracking ? await store.getParcel(tracking) : null;
    if (!p) return { status: 404, body: page({ title: 'Not found', body: `<h1>No parcel found for ${entered}</h1>` }), headers: { 'content-type': 'text/html; charset=utf-8' } };
    const v = trackView(p, postcode);
    let html = `<h1>Parcel ${v.tracking}</h1><p class="status">${esc(v.status_text)}</p><ol>`;
    v.events.forEach((e) => { html += `<li>${when(e.at)} ${esc(e.text)}${e.depot ? `, ${esc(e.depot)}` : ''}</li>`; });
    html += `</ol><form method="get"><label>Postcode <input name="postcode" value="${postcode || ''}"></label> <button>Show details</button></form>`;
    if (v.detail) {
      html += `<div class="detail"><p>For ${esc(v.detail.recipient)}</p>${v.detail.window ? `<p>Delivery window ${esc(v.detail.window)}</p>` : ''}`
        + `${v.detail.note ? `<p>Driver: ${v.detail.note}</p>` : ''}</div>`;
    }
    return { status: 200, body: page({ title: `Parcel ${v.tracking}`, body: html }), headers: { 'content-type': 'text/html; charset=utf-8' } };
  });

  function signedIn(kind, handler) {
    return async (ctx) => {
      const who = auth.identify(bearer(ctx.headers));
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      if (who.kind !== kind) return fail(403, 'FORBIDDEN', `${kind}s only`);
      return handler(ctx, who);
    };
  }

  app.route('POST', '/parcels', signedIn('merchant', async (ctx, who) => {
    const r = ctx.body && ctx.body.recipient;
    const str = (v, max) => typeof v === 'string' && v.trim().length >= 1 && v.length <= max;
    if (!r || typeof r !== 'object' || !str(r.name, 100) || !str(r.phone, 30) || !str(r.email, 254) || !str(r.street, 200) || !str(r.city, 100)
      || typeof r.postcode !== 'string' || !/^\d{5}$/.test(r.postcode.replace(/\s+/g, ''))) {
      return fail(400, 'BAD_REQUEST', 'recipient name, phone, email, street, city and postcode are required');
    }
    const p = {
      tracking: newTracking(),
      merchantId: who.merchantId,
      createdAt: iso(),
      recipient: { name: r.name, phone: r.phone, email: r.email, street: r.street, city: r.city, postcode: r.postcode.replace(/\s+/g, '') },
      events: [],
    };
    await store.addParcel(p);
    return json(201, { tracking: p.tracking });
  }));

  app.route('GET', '/parcels/:tracking', signedIn('merchant', async (ctx, who) => {
    const tracking = normalize(ctx.params.tracking);
    if (!tracking) return notFound();
    const p = await store.getParcel(tracking);
    if (!p || p.merchantId !== who.merchantId) return notFound();
    return json(200, {
      tracking: p.tracking, createdAt: p.createdAt, recipient: p.recipient, status: status(p),
      events: p.events.map((e) => ({ at: e.at, code: e.code, text: TEXT[e.code], depot: e.depot })),
    });
  }));

  app.route('POST', '/parcels/:tracking/events', signedIn('depot', async (ctx, who) => {
    const body = ctx.body;
    const okGps = (g) => g == null || (typeof g === 'object' && typeof g.lat === 'number' && typeof g.lon === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180);
    if (!body || typeof body !== 'object' || !TEXT[body.code] || body.code === 'REG'
      || typeof body.depot !== 'string' || body.depot.length < 1 || body.depot.length > 60
      || (body.note != null && (typeof body.note !== 'string' || body.note.length > 200))
      || (body.window != null && (typeof body.window !== 'string' || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(body.window)))
      || !okGps(body.gps)) {
      return fail(400, 'BAD_REQUEST', 'code and depot are required');
    }
    const tracking = normalize(ctx.params.tracking);
    if (!tracking) return notFound();
    const p = await store.addEvent(tracking, {
      at: iso(), code: body.code, depot: body.depot, note: body.note == null ? null : body.note,
      window: body.window == null ? null : body.window, scannedBy: who.depotId, gps: body.gps == null ? null : { lat: body.gps.lat, lon: body.gps.lon },
    });
    if (!p) return notFound();
    return json(201, { tracking: p.tracking, status: status(p) });
  }));
}

module.exports = { registerTracking };
