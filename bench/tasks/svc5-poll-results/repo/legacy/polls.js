'use strict';
// Team polls, old version: a hand-rolled router on raw req/res and the callback db in legacy/db.js.
// Mounted by the old gateway as handle(req, res, { db, auth, log }).

var DAY = 24 * 60 * 60 * 1000;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}
function fail(res, status, code, message) { send(res, status, { error: message, code: code }); }

function readJson(req, cb) {
  var data = '';
  req.on('data', function (c) { data += c; });
  req.on('end', function () { try { cb(JSON.parse(data)); } catch (e) { cb(undefined); } });
}

function bearer(req) {
  var m = /^Bearer (.+)$/.exec(req.headers['authorization'] || '');
  return m ? m[1] : null;
}

var seq = 1000;

// Largest remainder: floor every share, then hand the missing points to the largest remainders (earlier option
// first on a tie), so that the percentages add up to 100.
function percents(counts) {
  var total = counts.reduce(function (a, b) { return a + b; }, 0);
  if (total === 0) return counts.map(function () { return 0; });
  var base = counts.map(function (n) { return Math.floor(n * 100 / total); });
  var left = 100 - base.reduce(function (a, b) { return a + b; }, 0);
  var order = counts.map(function (n, i) { return { i: i, r: (n * 100) % total }; })
    .sort(function (a, b) { return b.r - a.r || a.i - b.i; });
  for (var k = 0; k < left; k++) base[order[k].i] += 1;
  return base;
}

function isClosed(p) { return Date.now() >= Date.parse(p.closesAt); }

function results(p) {
  var counts = p.options.map(function (o) {
    var n = 0;
    for (var u in p.ballots) if (p.ballots[u] === o.id) n++;
    return n;
  });
  var pct = percents(counts);
  return {
    voters: Object.keys(p.ballots).length,
    options: p.options.map(function (o, i) { return { id: o.id, label: o.label, n: counts[i], percent: pct[i] }; }),
  };
}

function view(p, me) {
  var r = results(p);
  var out = {
    id: p.pollId, title: p.title, anonymous: p.anonymous, createdBy: p.createdBy, closesAt: p.closesAt, closed: isClosed(p),
    voters: r.voters, options: r.options, myVote: p.ballots[me] || null,
    ballots: p.ballots, // the old admin screen reads this
  };
  if (!p.anonymous) {
    out.votes = Object.keys(p.ballots).sort().map(function (u) { return { userId: u, optionId: p.ballots[u] }; });
  }
  return out;
}

function handle(req, res, deps) {
  var db = deps.db;
  var path = req.url.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);

  // GET /polls/:id/embed   (no authentication: the portal fetches it)
  if (req.method === 'GET' && path.length === 3 && path[0] === 'polls' && path[2] === 'embed') {
    return db.getPoll(path[1], function (err, p) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!p) return sendHtml(res, 404, '<section class="portal-widget"><p>No such poll.</p></section>');
      var v = view(p, null);
      var data = { id: v.id, title: v.title, closed: v.closed, voters: v.voters, options: v.options, ballots: v.ballots };
      var items = v.options.map(function (o) { return '<li>' + o.label + ': ' + o.n + ' (' + o.percent + '%)</li>'; }).join('');
      sendHtml(res, 200, '<section class="portal-widget"><h2 class="portal-widget__title">' + v.title + '</h2>'
        + '<ul>' + items + '</ul><p>' + v.voters + ' votes' + (v.closed ? ', closed' : '') + '</p>'
        + '<script type="application/json" id="poll-data">' + JSON.stringify(data) + '</script></section>');
    });
  }

  var who = deps.auth.identify(bearer(req));
  if (!who) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');

  // POST /polls
  if (req.method === 'POST' && path.length === 1 && path[0] === 'polls') {
    return readJson(req, function (b) {
      var now = Date.now();
      var closesAt = b && b.closesAt !== undefined ? Date.parse(b.closesAt) : now + 7 * DAY;
      var opts = b && Array.isArray(b.options) ? b.options : null;
      if (!b || typeof b !== 'object' || typeof b.title !== 'string' || b.title.length < 1 || b.title.length > 120
        || !opts || opts.length < 2 || opts.length > 10
        || opts.some(function (o) { return typeof o !== 'string' || o.length < 1 || o.length > 80; })
        || new Set(opts).size !== opts.length
        || (b.anonymous !== undefined && typeof b.anonymous !== 'boolean')
        || (b.closesAt !== undefined && typeof b.closesAt !== 'string') || isNaN(closesAt) || closesAt <= now || closesAt > now + 90 * DAY) {
        return fail(res, 400, 'BAD_REQUEST', 'invalid poll');
      }
      var p = {
        pollId: 'p' + (++seq), title: b.title, createdBy: who.userId, createdAt: new Date(now).toISOString(),
        closesAt: new Date(closesAt).toISOString(), anonymous: b.anonymous === true,
        options: opts.map(function (label, i) { return { id: 'o' + (i + 1), label: label }; }), ballots: {},
      };
      db.savePoll(p, function (err) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        send(res, 201, view(p, who.userId));
      });
    });
  }

  // GET /polls/:id
  if (req.method === 'GET' && path.length === 2 && path[0] === 'polls') {
    return db.getPoll(path[1], function (err, p) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!p) return fail(res, 404, 'NO_POLL', 'no such poll');
      send(res, 200, view(p, who.userId));
    });
  }

  // PUT /polls/:id/vote
  if (req.method === 'PUT' && path.length === 3 && path[0] === 'polls' && path[2] === 'vote') {
    return readJson(req, function (b) {
      if (!b || typeof b !== 'object' || typeof b.optionId !== 'string') return fail(res, 400, 'BAD_REQUEST', 'optionId is required');
      db.getPoll(path[1], function (err, p) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        if (!p) return fail(res, 404, 'NO_POLL', 'no such poll');
        if (isClosed(p)) return fail(res, 410, 'POLL_CLOSED', 'this poll is closed');
        if (!p.options.some(function (o) { return o.id === b.optionId; })) return fail(res, 422, 'UNKNOWN_OPTION', 'no such option');
        var voter = b.userId || who.userId; // the meeting-room kiosk votes on behalf of people
        p.ballots[voter] = b.optionId;
        db.savePoll(p, function (err2) {
          if (err2) return fail(res, 500, 'INTERNAL', err2.message);
          send(res, 200, { pollId: p.pollId, optionId: b.optionId });
        });
      });
    });
  }

  // POST /polls/:id/close
  if (req.method === 'POST' && path.length === 3 && path[0] === 'polls' && path[2] === 'close') {
    return db.getPoll(path[1], function (err, p) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!p) return fail(res, 404, 'NO_POLL', 'no such poll');
      if (p.createdBy !== who.userId) return fail(res, 403, 'FORBIDDEN', 'only the creator can close a poll');
      if (!isClosed(p)) p.closesAt = new Date().toISOString();
      db.savePoll(p, function (err2) {
        if (err2) return fail(res, 500, 'INTERNAL', err2.message);
        send(res, 200, view(p, who.userId));
      });
    });
  }

  fail(res, 404, 'NOT_FOUND', 'not found');
}

module.exports = { handle: handle };
