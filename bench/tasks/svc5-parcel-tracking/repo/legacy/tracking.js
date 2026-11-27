'use strict';
// Boxwell parcel tracking, old version: a hand-rolled router on raw req/res and the callback db in legacy/db.js.
// Mounted by the old gateway as handle(req, res, { db, auth, log }).

var TEXT = {
  REG: 'Registered', ARR: 'Arrived at depot', DEP: 'Left depot', OFD: 'Out for delivery',
  ATT: 'Delivery attempted', DLV: 'Delivered', RTS: 'Returned to sender',
};

function send(res, status, body, headers) {
  var h = { 'Content-Type': 'application/json; charset=utf-8' };
  for (var k in headers || {}) h[k] = headers[k];
  res.writeHead(status, h);
  res.end(JSON.stringify(body));
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function fail(res, status, code, message) { send(res, status, { error: message, code: code }); }
function notFound(res) { send(res, 404, { error: 'no such parcel', code: 44 }); }

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function readJson(req, cb) {
  var data = '';
  req.on('data', function (c) { data += c; });
  req.on('end', function () { try { cb(JSON.parse(data)); } catch (e) { cb(undefined); } });
}

function bearer(req) {
  var m = /^Bearer (.+)$/.exec(req.headers['authorization'] || '');
  return m ? m[1] : null;
}

// Tracking numbers are typed by people: case and spaces do not matter.
function normalize(raw) {
  if (!/^([A-Za-z0-9]+\s?)+$/.test(raw)) return null;
  var n = raw.replace(/\s+/g, '').toUpperCase();
  return /^BX\d{10}$/.test(n) ? n : null;
}

function newTracking() {
  var digits = '';
  for (var i = 0; i < 10; i++) digits += Math.floor(Math.random() * 10);
  return 'BX' + digits;
}

function status(p) { return p.events.length ? p.events[p.events.length - 1].code : 'REG'; }

function initials(name) {
  return name.trim().split(/\s+/).map(function (part) { return part[0].toUpperCase() + '.'; }).join(' ');
}

function latest(p, field) {
  for (var i = p.events.length - 1; i >= 0; i--) if (p.events[i][field] != null) return p.events[i][field];
  return null;
}

function trackView(p, postcode) {
  var detail = null;
  if (postcode != null && postcode.replace(/\s+/g, '') === p.recipient.postcode) {
    detail = { recipient: initials(p.recipient.name), window: latest(p, 'window'), note: latest(p, 'note') };
  }
  return {
    tracking: p.tracking,
    status: status(p),
    status_text: TEXT[status(p)],
    events: p.events.map(function (e) { return Object.assign({ text: TEXT[e.code] }, e); }),
    detail: detail,
  };
}

function when(iso) { return iso.slice(0, 10) + ' ' + iso.slice(11, 16) + ' UTC'; }

function handle(req, res, deps) {
  var db = deps.db;
  deps.log.info('tracking request', { method: req.method, url: req.url });
  var parts = req.url.split('?');
  var path = parts[0].split('/').filter(Boolean).map(decodeURIComponent);
  var query = new URLSearchParams(parts[1] || '');

  // GET /track/:number  and  GET /track/:number/page   (public)
  if (req.method === 'GET' && path[0] === 'track' && (path.length === 2 || (path.length === 3 && path[2] === 'page'))) {
    var asPage = path.length === 3;
    var entered = path[1];
    var postcode = query.get('postcode');
    var tracking = normalize(entered);
    var missing = function () {
      if (!asPage) return notFound(res);
      sendHtml(res, 404, '<!doctype html><html><head><meta charset="utf-8"><title>Not found</title></head><body>'
        + '<h1>No parcel found for ' + entered + '</h1></body></html>');
    };
    if (!tracking) return missing();
    return db.getParcel(tracking, function (err, p) {
      if (err) return fail(res, 500, 'INTERNAL', 'internal error');
      if (!p) return missing();
      var view = trackView(p, postcode);
      if (!asPage) return send(res, 200, view, { 'Cache-Control': 'public, max-age=60' });
      var html = '<!doctype html><html><head><meta charset="utf-8"><title>Parcel ' + view.tracking + '</title></head><body>'
        + '<h1>Parcel ' + view.tracking + '</h1>'
        + '<p class="status">' + esc(view.status_text) + '</p><ol>';
      view.events.forEach(function (e) {
        html += '<li>' + when(e.at) + ' ' + esc(e.text) + (e.depot ? ', ' + esc(e.depot) : '') + '</li>';
      });
      html += '</ol><form method="get"><label>Postcode <input name="postcode" value="' + (postcode || '') + '"></label> <button>Show details</button></form>';
      if (view.detail) {
        html += '<div class="detail"><p>For ' + esc(view.detail.recipient) + '</p>'
          + (view.detail.window ? '<p>Delivery window ' + esc(view.detail.window) + '</p>' : '')
          + (view.detail.note ? '<p>Driver: ' + view.detail.note + '</p>' : '') + '</div>';
      }
      sendHtml(res, 200, html + '</body></html>');
    });
  }

  var who = deps.auth.identify(bearer(req));
  if (!who) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');

  // POST /parcels   (merchants)
  if (req.method === 'POST' && path.length === 1 && path[0] === 'parcels') {
    if (who.kind !== 'merchant') return fail(res, 403, 'FORBIDDEN', 'merchants only');
    return readJson(req, function (body) {
      var r = body && body.recipient;
      var str = function (v, max) { return typeof v === 'string' && v.trim().length >= 1 && v.length <= max; };
      if (!r || typeof r !== 'object' || !str(r.name, 100) || !str(r.phone, 30) || !str(r.email, 254) || !str(r.street, 200) || !str(r.city, 100)
        || typeof r.postcode !== 'string' || !/^\d{5}$/.test(r.postcode.replace(/\s+/g, ''))) {
        return fail(res, 400, 'BAD_REQUEST', 'recipient name, phone, email, street, city and postcode are required');
      }
      var p = {
        tracking: newTracking(),
        merchantId: who.merchantId,
        createdAt: new Date().toISOString(),
        recipient: { name: r.name, phone: r.phone, email: r.email, street: r.street, city: r.city, postcode: r.postcode.replace(/\s+/g, '') },
        events: [],
      };
      db.saveParcel(p, function (err) {
        if (err) return fail(res, 500, 'INTERNAL', 'internal error');
        send(res, 201, { tracking: p.tracking });
      });
    });
  }

  // GET /parcels/:tracking   (the merchant who created it)
  if (req.method === 'GET' && path.length === 2 && path[0] === 'parcels') {
    if (who.kind !== 'merchant') return fail(res, 403, 'FORBIDDEN', 'merchants only');
    var mt = normalize(path[1]);
    if (!mt) return notFound(res);
    return db.getParcel(mt, function (err, p) {
      if (err) return fail(res, 500, 'INTERNAL', 'internal error');
      if (!p || p.merchantId !== who.merchantId) return notFound(res);
      send(res, 200, {
        tracking: p.tracking, createdAt: p.createdAt, recipient: p.recipient, status: status(p),
        events: p.events.map(function (e) { return { at: e.at, code: e.code, text: TEXT[e.code], depot: e.depot }; }),
      });
    });
  }

  // POST /parcels/:tracking/events   (depot scanners)
  if (req.method === 'POST' && path.length === 3 && path[0] === 'parcels' && path[2] === 'events') {
    if (who.kind !== 'depot') return fail(res, 403, 'FORBIDDEN', 'depots only');
    var et = normalize(path[1]);
    return readJson(req, function (body) {
      var okGps = function (g) { return g == null || (typeof g === 'object' && typeof g.lat === 'number' && typeof g.lon === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180); };
      if (!body || typeof body !== 'object' || !TEXT[body.code] || body.code === 'REG'
        || typeof body.depot !== 'string' || body.depot.length < 1 || body.depot.length > 60
        || (body.note != null && (typeof body.note !== 'string' || body.note.length > 200))
        || (body.window != null && (typeof body.window !== 'string' || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(body.window)))
        || !okGps(body.gps)) {
        return fail(res, 400, 'BAD_REQUEST', 'code and depot are required');
      }
      if (!et) return notFound(res);
      db.getParcel(et, function (err, p) {
        if (err) return fail(res, 500, 'INTERNAL', 'internal error');
        if (!p) return notFound(res);
        p.events.push({ at: new Date().toISOString(), code: body.code, depot: body.depot, note: body.note == null ? null : body.note,
          window: body.window == null ? null : body.window, scannedBy: who.depotId, gps: body.gps == null ? null : { lat: body.gps.lat, lon: body.gps.lon } });
        db.saveParcel(p, function (err2) {
          if (err2) return fail(res, 500, 'INTERNAL', 'internal error');
          send(res, 201, { tracking: p.tracking, status: status(p) });
        });
      });
    });
  }

  fail(res, 404, 'NOT_FOUND', 'not found');
}

module.exports = { handle: handle };
