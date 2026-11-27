'use strict';
// Beanstamp loyalty, old version: a hand-rolled router on raw req/res and the callback db in legacy/db.js.
// Mounted by the old gateway as handle(req, res, { db, auth, log }). To be replaced by a module on src/app.js.
var REWARDS = require('../src/rewards.js').REWARDS;

var RATE = { green: 10, gold: 15 };

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function fail(res, status, code, message) {
  send(res, status, { error: message, code: code });
}

function readJson(req, cb) {
  var data = '';
  req.on('data', function (c) { data += c; });
  req.on('end', function () {
    try { cb(JSON.parse(data)); } catch (e) { cb(undefined); }
  });
}

function bearer(req) {
  var h = req.headers['authorization'] || '';
  var m = /^Bearer (.+)$/.exec(h);
  return m ? m[1] : null;
}

function isoNow() { return new Date().toISOString(); }

function canRead(who, memberNo) {
  return who.kind === 'staff' || (who.kind === 'member' && who.memberNo === memberNo);
}

function balanceView(m) {
  return { member_no: m.memberNo, pointsBalance: m.pointsBalance, tier: m.tier };
}

function profileView(m) {
  return { member_no: m.memberNo, displayName: m.displayName, tier: m.tier, marketingOptIn: m.marketingOptIn, joinedAt: m.joinedAt };
}

function handle(req, res, deps) {
  var db = deps.db;
  var log = deps.log;
  log.info('loyalty request', { method: req.method, url: req.url, headers: req.headers });

  var who = deps.auth.identify(bearer(req));
  if (!who) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');

  var url = req.url.split('?');
  var path = url[0].split('/').filter(Boolean);
  var query = new URLSearchParams(url[1] || '');

  // GET /v1/members/:no/balance
  if (req.method === 'GET' && path.length === 4 && path[0] === 'v1' && path[1] === 'members' && path[3] === 'balance') {
    var no = decodeURIComponent(path[2]);
    if (!canRead(who, no)) return fail(res, 403, 'FORBIDDEN', 'not your account');
    return db.getMember(no, function (err, m) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
      send(res, 200, balanceView(m));
    });
  }

  // GET /v1/members/:no/history?limit=
  if (req.method === 'GET' && path.length === 4 && path[0] === 'v1' && path[1] === 'members' && path[3] === 'history') {
    var hno = decodeURIComponent(path[2]);
    var limit = Number(query.get('limit'));
    if (!Number.isInteger(limit) || limit < 1) limit = 20;
    if (limit > 50) limit = 50;
    return db.getMember(hno, function (err, m) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
      db.listEntries(hno, function (err2, list) {
        if (err2) return fail(res, 500, 'INTERNAL', err2.message);
        list.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id; });
        send(res, 200, {
          member_no: hno,
          entries: list.slice(0, limit).map(function (e) { return { id: e.id, type: e.type, points: e.points, at: e.at, ref: e.ref }; }),
        });
      });
    });
  }

  // POST /v1/purchases
  if (req.method === 'POST' && path.length === 2 && path[0] === 'v1' && path[1] === 'purchases') {
    if (who.kind !== 'till') return fail(res, 403, 'FORBIDDEN', 'tills only');
    return readJson(req, function (body) {
      if (!body || typeof body !== 'object' || typeof body.memberNo !== 'string' || typeof body.receipt !== 'string'
        || body.receipt.length < 1 || body.receipt.length > 64 || typeof body.amount !== 'string'
        || !/^-?\d+(\.\d{1,2})?$/.test(body.amount) || parseFloat(body.amount) > 10000) {
        return fail(res, 400, 'BAD_REQUEST', 'memberNo, receipt and amount are required');
      }
      db.findEntryByReceipt(body.receipt, function (err, seen) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (seen) {
          return db.getMember(seen.memberNo, function (err2, owner) {
            if (err2) return fail(res, 500, 'INTERNAL', err2.message);
            send(res, 200, { entryId: seen.id, awarded: seen.points, pointsBalance: owner.pointsBalance, duplicate: true });
          });
        }
        db.getMember(body.memberNo, function (err3, m) {
          if (err3) return fail(res, 500, 'INTERNAL', err3.message);
          if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
          var awarded = Math.floor(parseFloat(body.amount) * RATE[m.tier]);
          m.pointsBalance += awarded;
          db.saveMember(m, function (err4) {
            if (err4) return fail(res, 500, 'INTERNAL', err4.message);
            db.addEntry({ memberNo: m.memberNo, type: 'earn', points: awarded, at: isoNow(), ref: body.receipt, receipt: body.receipt }, function (err5, id) {
              if (err5) return fail(res, 500, 'INTERNAL', err5.message);
              send(res, 201, { entryId: id, awarded: awarded, pointsBalance: m.pointsBalance });
            });
          });
        });
      });
    });
  }

  // POST /v1/members/:no/redemptions
  if (req.method === 'POST' && path.length === 4 && path[0] === 'v1' && path[1] === 'members' && path[3] === 'redemptions') {
    var rno = decodeURIComponent(path[2]);
    if (who.kind !== 'member' || who.memberNo !== rno) return fail(res, 403, 'FORBIDDEN', 'not your account');
    return readJson(req, function (body) {
      if (!body || typeof body !== 'object' || typeof body.reward !== 'string') return fail(res, 400, 'BAD_REQUEST', 'reward is required');
      var cost = REWARDS[body.reward];
      if (!cost) return fail(res, 422, 'UNKNOWN_REWARD', 'no such reward');
      db.getMember(rno, function (err, m) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
        if (m.pointsBalance < cost) return fail(res, 402, 'LOW_BALANCE', 'insufficient points');
        m.pointsBalance -= cost;
        db.saveMember(m, function (err2) {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          db.addEntry({ memberNo: rno, type: 'redeem', points: -cost, at: isoNow(), ref: body.reward }, function (err3, id) {
            if (err3) return fail(res, 500, 'INTERNAL', err3.message);
            send(res, 201, { entryId: id, spent: cost, pointsBalance: m.pointsBalance });
          });
        });
      });
    });
  }

  // PATCH /v1/members/:no
  if (req.method === 'PATCH' && path.length === 3 && path[0] === 'v1' && path[1] === 'members') {
    var pno = decodeURIComponent(path[2]);
    if (who.kind !== 'member' || who.memberNo !== pno) return fail(res, 403, 'FORBIDDEN', 'not your account');
    return readJson(req, function (body) {
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'BAD_REQUEST', 'expected an object');
      if ('displayName' in body && (typeof body.displayName !== 'string' || body.displayName.length < 1 || body.displayName.length > 40)) {
        return fail(res, 400, 'BAD_REQUEST', 'displayName must be 1 to 40 characters');
      }
      if ('marketingOptIn' in body && typeof body.marketingOptIn !== 'boolean') return fail(res, 400, 'BAD_REQUEST', 'marketingOptIn must be true or false');
      db.getMember(pno, function (err, m) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
        for (var k in body) m[k] = body[k];
        db.saveMember(m, function (err2) {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          send(res, 200, profileView(m));
        });
      });
    });
  }

  // POST /v1/members/:no/adjustments
  if (req.method === 'POST' && path.length === 4 && path[0] === 'v1' && path[1] === 'members' && path[3] === 'adjustments') {
    var ano = decodeURIComponent(path[2]);
    if (who.kind !== 'staff') return fail(res, 403, 'FORBIDDEN', 'staff only');
    return readJson(req, function (body) {
      if (!body || typeof body !== 'object' || !Number.isInteger(body.points) || body.points === 0 || Math.abs(body.points) > 100000
        || typeof body.reason !== 'string' || body.reason.length < 1 || body.reason.length > 200) {
        return fail(res, 400, 'BAD_REQUEST', 'points and reason are required');
      }
      db.getMember(ano, function (err, m) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (!m) return fail(res, 404, 'NO_MEMBER', 'no such member');
        if (m.pointsBalance + body.points < 0) return fail(res, 402, 'LOW_BALANCE', 'insufficient points');
        m.pointsBalance += body.points;
        db.saveMember(m, function (err2) {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          db.addEntry({ memberNo: ano, type: 'adjust', points: body.points, at: isoNow(), ref: body.reason }, function (err3, id) {
            if (err3) return fail(res, 500, 'INTERNAL', err3.message);
            send(res, 201, { entryId: id, pointsBalance: m.pointsBalance });
          });
        });
      });
    });
  }

  fail(res, 404, 'NOT_FOUND', 'not found');
}

module.exports = { handle: handle };
