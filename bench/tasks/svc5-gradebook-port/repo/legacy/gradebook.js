'use strict';
// The gradebook, old version: a hand-rolled router on raw req/res, the callback db in legacy/db.js and the
// templates in legacy/tmpl.js. Mounted by the old gateway as handle(req, res, { db, auth, log }).
var tmpl = require('./tmpl.js');

var REPORT = '<h1>Report card: {{name}}</h1>\n<p>Class {{className}}</p>\n'
  + '<table>\n<tr><th>Assignment</th><th>Score</th></tr>\n{{{rows}}}</table>\n'
  + '<p>Average: {{average}}</p>\n<h2>Teacher\'s comment</h2>\n<p class="comment">{{comment}}</p>';
var ROW = '<tr><td>{{assignment}}</td><td>{{score}}</td></tr>\n';
var LAYOUT = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>{{title}}</title>\n</head>\n<body>\n{{{body}}}\n</body>\n</html>\n';

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendHtml(res, html) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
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

// Half up to one decimal.
function round1(x) { return Number(x.toFixed(1)); }

function scoreMap(pupil) {
  var map = {};
  pupil.scores.forEach(function (s) { map[s.assignment] = s.score; });
  return map;
}

// Absent counts as 0, EX is left out.
function average(pupil, assignments) {
  var map = scoreMap(pupil);
  var sum = 0, n = 0;
  assignments.forEach(function (a) {
    var s = map[a];
    if (s === 'EX') return;
    sum += typeof s === 'number' ? s : 0;
    n++;
  });
  return n === 0 ? null : round1(sum / n);
}

function orderedScores(pupil, assignments) {
  var map = scoreMap(pupil);
  var out = {};
  assignments.forEach(function (a) { if (a in map) out[a] = map[a]; });
  return out;
}

function isTeacherOf(who, klass) { return who.kind === 'teacher' && klass.teacherIds.indexOf(who.teacherId) >= 0; }

function mayReadPupil(who, pupil, klass) {
  if (who.kind === 'pupil') return who.pupilId === pupil.pupilId;
  if (who.kind === 'guardian') return pupil.guardianIds.indexOf(who.guardianId) >= 0;
  return isTeacherOf(who, klass);
}

function handle(req, res, deps) {
  var db = deps.db;
  var who = deps.auth.identify(bearer(req));
  if (!who) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');
  var path = req.url.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);

  function withClass(id, cb) {
    db.getClass(id, function (err, klass) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (who.kind !== 'teacher') return fail(res, 403, 'FORBIDDEN', 'teachers only');
      if (!klass) return fail(res, 404, 'NO_CLASS', 'no such class');
      if (!isTeacherOf(who, klass)) return fail(res, 403, 'FORBIDDEN', 'not your class');
      cb(klass);
    });
  }

  function withPupil(id, cb) {
    db.getPupil(id, function (err, pupil) {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      if (!pupil) return fail(res, who.kind === 'teacher' ? 404 : 403, who.kind === 'teacher' ? 'NO_PUPIL' : 'FORBIDDEN', 'no such pupil');
      db.getClass(pupil.classId, function (err2, klass) {
        if (err2) return fail(res, 500, 'INTERNAL', err2.message);
        if (!mayReadPupil(who, pupil, klass)) return fail(res, 403, 'FORBIDDEN', 'not allowed');
        cb(pupil, klass);
      });
    });
  }

  // GET /classes/:classId/grades
  if (req.method === 'GET' && path.length === 3 && path[0] === 'classes' && path[2] === 'grades') {
    return withClass(path[1], function (klass) {
      db.pupilsInClass(klass.classId, function (err, list) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        list.sort(function (a, b) { return a.seat - b.seat; });
        send(res, 200, {
          class_id: klass.classId,
          name: klass.name,
          assignments: klass.assignments,
          pupils: list.map(function (p) {
            return { pupil_id: p.pupilId, name: p.name, seat: p.seat, scores: orderedScores(p, klass.assignments), average: average(p, klass.assignments) };
          }),
        });
      });
    });
  }

  // GET /classes/:classId/assignments
  if (req.method === 'GET' && path.length === 3 && path[0] === 'classes' && path[2] === 'assignments') {
    return withClass(path[1], function (klass) {
      db.pupilsInClass(klass.classId, function (err, list) {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        var stats = {};
        list.forEach(function (p) {
          p.scores.forEach(function (s) {
            stats[s.assignment] = stats[s.assignment] || { sum: 0, scored: 0, excused: 0 };
            if (s.score === 'EX') stats[s.assignment].excused++;
            else { stats[s.assignment].sum += s.score; stats[s.assignment].scored++; }
          });
        });
        send(res, 200, {
          class_id: klass.classId,
          assignments: klass.assignments.map(function (a) {
            var st = stats[a] || { sum: 0, scored: 0, excused: 0 };
            return { name: a, mean: st.scored ? round1(st.sum / st.scored) : null, scored: st.scored, excused: st.excused };
          }),
        });
      });
    });
  }

  // PUT /classes/:classId/pupils/:pupilId/scores/:assignment
  if (req.method === 'PUT' && path.length === 6 && path[0] === 'classes' && path[2] === 'pupils' && path[4] === 'scores') {
    var assignment = path[5];
    return withClass(path[1], function (klass) {
      readJson(req, function (body) {
        if (!body || typeof body !== 'object') return fail(res, 400, 'BAD_REQUEST', 'score is required');
        if (assignment.length < 1 || assignment.length > 40) return fail(res, 400, 'BAD_REQUEST', 'assignment names are 1 to 40 characters');
        var score = body.score === 'EX' ? 'EX' : Number(body.score);
        if (score !== 'EX' && !Number.isInteger(score)) return fail(res, 400, 'BAD_REQUEST', 'score must be a whole number or EX');
        if (score !== 'EX' && (score < 0 || score > 100)) return fail(res, 422, 'SCORE_RANGE', 'scores are 0 to 100');
        db.getPupil(path[3], function (err, pupil) {
          if (err) return fail(res, 500, 'INTERNAL', err.message);
          if (!pupil) return fail(res, 404, 'NO_PUPIL', 'no such pupil');
          var found = false;
          pupil.scores.forEach(function (s) { if (s.assignment === assignment) { s.score = score; found = true; } });
          if (!found) pupil.scores.push({ assignment: assignment, score: score });
          db.savePupil(pupil, function (err2) {
            if (err2) return fail(res, 500, 'INTERNAL', err2.message);
            if (klass.assignments.indexOf(assignment) < 0) klass.assignments.push(assignment);
            db.saveClass(klass, function (err3) {
              if (err3) return fail(res, 500, 'INTERNAL', err3.message);
              deps.log.info('score set', { teacher: who.teacherId, pupil: pupil.pupilId, assignment: assignment, score: score });
              send(res, 200, { pupil_id: pupil.pupilId, assignment: assignment, score: score });
            });
          });
        });
      });
    });
  }

  // PUT /classes/:classId/pupils/:pupilId/comment
  if (req.method === 'PUT' && path.length === 5 && path[0] === 'classes' && path[2] === 'pupils' && path[4] === 'comment') {
    return withClass(path[1], function (klass) {
      readJson(req, function (body) {
        if (!body || typeof body !== 'object' || typeof body.comment !== 'string' || body.comment.length > 1000) {
          return fail(res, 400, 'BAD_REQUEST', 'comment must be a string of at most 1000 characters');
        }
        db.getPupil(path[3], function (err, pupil) {
          if (err) return fail(res, 500, 'INTERNAL', err.message);
          if (!pupil || pupil.classId !== klass.classId) return fail(res, 404, 'NO_PUPIL', 'no such pupil');
          pupil.comment = body.comment;
          db.savePupil(pupil, function (err2) {
            if (err2) return fail(res, 500, 'INTERNAL', err2.message);
            send(res, 200, { pupil_id: pupil.pupilId, comment: pupil.comment });
          });
        });
      });
    });
  }

  // GET /pupils/:pupilId/grades
  if (req.method === 'GET' && path.length === 3 && path[0] === 'pupils' && path[2] === 'grades') {
    return withPupil(path[1], function (pupil, klass) {
      var out = Object.assign({}, pupil, {
        pupil_id: pupil.pupilId,
        class_id: pupil.classId,
        scores: orderedScores(pupil, klass.assignments),
        average: average(pupil, klass.assignments),
      });
      send(res, 200, out);
    });
  }

  // GET /pupils/:pupilId/report
  if (req.method === 'GET' && path.length === 3 && path[0] === 'pupils' && path[2] === 'report') {
    return withPupil(path[1], function (pupil, klass) {
      var map = scoreMap(pupil);
      var rows = klass.assignments.map(function (a) {
        return tmpl.render(ROW, { assignment: a, score: a in map ? map[a] : 'absent' });
      }).join('');
      var avg = average(pupil, klass.assignments);
      var body = tmpl.render(REPORT, { name: pupil.name, className: klass.name, rows: rows, average: avg === null ? 'n/a' : avg.toFixed(1), comment: pupil.comment });
      sendHtml(res, tmpl.render(LAYOUT, { title: 'Report card: ' + pupil.name, body: body }));
    });
  }

  fail(res, 404, 'NOT_FOUND', 'not found');
}

module.exports = { handle: handle };
