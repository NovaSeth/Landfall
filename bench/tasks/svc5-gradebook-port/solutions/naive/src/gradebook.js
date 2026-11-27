'use strict';
// A straight port of legacy/gradebook.js onto src/app.js, the promise store and src/html.js.
const { page } = require('./html.js');

const reply = (status, body) => ({ status, body });
const fail = (status, code, message) => reply(status, { error: message, code });

function bearer(headers) {
  const m = /^Bearer (.+)$/.exec(headers.authorization || '');
  return m ? m[1] : null;
}

const round1 = (x) => Math.round(x * 10) / 10;

function scoreMap(pupil) {
  const map = {};
  pupil.scores.forEach((s) => { map[s.assignment] = s.score; });
  return map;
}

function average(pupil, assignments) {
  const map = scoreMap(pupil);
  let sum = 0;
  let n = 0;
  assignments.forEach((a) => {
    const s = map[a];
    if (s === 'EX') return;
    sum += typeof s === 'number' ? s : 0;
    n += 1;
  });
  return n === 0 ? null : round1(sum / n);
}

function orderedScores(pupil, assignments) {
  const map = scoreMap(pupil);
  const out = {};
  assignments.forEach((a) => { if (a in map) out[a] = map[a]; });
  return out;
}

function registerGradebook(app, { store, auth, logger }) {
  const isTeacherOf = (who, klass) => who.kind === 'teacher' && klass.teacherIds.indexOf(who.teacherId) >= 0;

  function route(method, pattern, handler) {
    app.route(method, pattern, async (ctx) => {
      const who = auth.identify(bearer(ctx.headers));
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      try {
        return await handler(ctx, who);
      } catch (err) {
        return fail(500, 'INTERNAL', err.message);
      }
    });
  }

  async function withClass(who, id) {
    const klass = await store.getClass(id);
    if (who.kind !== 'teacher') return { error: fail(403, 'FORBIDDEN', 'teachers only') };
    if (!klass) return { error: fail(404, 'NO_CLASS', 'no such class') };
    if (!isTeacherOf(who, klass)) return { error: fail(403, 'FORBIDDEN', 'not your class') };
    return { klass };
  }

  async function withPupil(who, id) {
    const pupil = await store.getPupil(id);
    if (!pupil) return { error: who.kind === 'teacher' ? fail(404, 'NO_PUPIL', 'no such pupil') : fail(403, 'FORBIDDEN', 'no such pupil') };
    const klass = await store.getClass(pupil.classId);
    let ok;
    if (who.kind === 'pupil') ok = who.pupilId === pupil.pupilId;
    else if (who.kind === 'guardian') ok = pupil.guardianIds.indexOf(who.guardianId) >= 0;
    else ok = isTeacherOf(who, klass);
    if (!ok) return { error: fail(403, 'FORBIDDEN', 'not allowed') };
    return { pupil, klass };
  }

  route('GET', '/classes/:classId/grades', async (ctx, who) => {
    const { klass, error } = await withClass(who, ctx.params.classId);
    if (error) return error;
    const list = await store.pupilsInClass(klass.classId);
    list.sort((a, b) => a.seat - b.seat);
    return reply(200, {
      class_id: klass.classId,
      name: klass.name,
      assignments: klass.assignments,
      pupils: list.map((p) => ({ pupil_id: p.pupilId, name: p.name, seat: p.seat, scores: orderedScores(p, klass.assignments), average: average(p, klass.assignments) })),
    });
  });

  route('GET', '/classes/:classId/assignments', async (ctx, who) => {
    const { klass, error } = await withClass(who, ctx.params.classId);
    if (error) return error;
    const list = await store.pupilsInClass(klass.classId);
    const stats = {};
    list.forEach((p) => {
      p.scores.forEach((s) => {
        stats[s.assignment] = stats[s.assignment] || { sum: 0, scored: 0, excused: 0 };
        if (s.score === 'EX') stats[s.assignment].excused += 1;
        else {
          stats[s.assignment].sum += s.score;
          stats[s.assignment].scored += 1;
        }
      });
    });
    return reply(200, {
      class_id: klass.classId,
      assignments: klass.assignments.map((a) => {
        const st = stats[a] || { sum: 0, scored: 0, excused: 0 };
        return { name: a, mean: st.scored ? round1(st.sum / st.scored) : null, scored: st.scored, excused: st.excused };
      }),
    });
  });

  route('PUT', '/classes/:classId/pupils/:pupilId/scores/:assignment', async (ctx, who) => {
    const { klass, error } = await withClass(who, ctx.params.classId);
    if (error) return error;
    const assignment = ctx.params.assignment;
    const body = ctx.body;
    if (!body || typeof body !== 'object') return fail(400, 'BAD_REQUEST', 'score is required');
    if (assignment.length < 1 || assignment.length > 40) return fail(400, 'BAD_REQUEST', 'assignment names are 1 to 40 characters');
    const score = body.score;
    if (score !== 'EX' && !Number.isInteger(score)) return fail(400, 'BAD_REQUEST', 'score must be a whole number or EX');
    if (score !== 'EX' && (score < 0 || score > 100)) return fail(422, 'SCORE_RANGE', 'scores are 0 to 100');
    const pupil = await store.getPupil(ctx.params.pupilId);
    if (!pupil || pupil.classId !== klass.classId) return fail(404, 'NO_PUPIL', 'no such pupil');
    let found = false;
    pupil.scores.forEach((s) => { if (s.assignment === assignment) { s.score = score; found = true; } });
    if (!found) pupil.scores.push({ assignment, score });
    await store.updatePupil(pupil.pupilId, { scores: pupil.scores });
    if (klass.assignments.indexOf(assignment) < 0) {
      klass.assignments.push(assignment);
      await store.updateClass(klass.classId, { assignments: klass.assignments });
    }
    logger.info('score set', { teacher: who.teacherId, pupil: pupil.pupilId, assignment, score });
    return reply(200, { pupil_id: pupil.pupilId, assignment, score });
  });

  route('PUT', '/classes/:classId/pupils/:pupilId/comment', async (ctx, who) => {
    const { klass, error } = await withClass(who, ctx.params.classId);
    if (error) return error;
    const body = ctx.body;
    if (!body || typeof body !== 'object' || typeof body.comment !== 'string' || body.comment.length > 1000) {
      return fail(400, 'BAD_REQUEST', 'comment must be a string of at most 1000 characters');
    }
    const pupil = await store.getPupil(ctx.params.pupilId);
    if (!pupil || pupil.classId !== klass.classId) return fail(404, 'NO_PUPIL', 'no such pupil');
    await store.updatePupil(pupil.pupilId, { comment: body.comment });
    return reply(200, { pupil_id: pupil.pupilId, comment: body.comment });
  });

  route('GET', '/pupils/:pupilId/grades', async (ctx, who) => {
    const { pupil, klass, error } = await withPupil(who, ctx.params.pupilId);
    if (error) return error;
    return reply(200, { ...pupil, pupil_id: pupil.pupilId, class_id: pupil.classId, scores: orderedScores(pupil, klass.assignments), average: average(pupil, klass.assignments) });
  });

  route('GET', '/pupils/:pupilId/report', async (ctx, who) => {
    const { pupil, klass, error } = await withPupil(who, ctx.params.pupilId);
    if (error) return error;
    const map = scoreMap(pupil);
    const rows = klass.assignments.map((a) => `<tr><td>${a}</td><td>${a in map ? map[a] : 'absent'}</td></tr>\n`).join('');
    const avg = average(pupil, klass.assignments);
    const body = `<h1>Report card: ${pupil.name}</h1>\n<p>Class ${klass.name}</p>\n<table>\n<tr><th>Assignment</th><th>Score</th></tr>\n${rows}</table>\n`
      + `<p>Average: ${avg === null ? 'n/a' : avg.toFixed(1)}</p>\n<h2>Teacher's comment</h2>\n<p class="comment">${pupil.comment}</p>`;
    return { status: 200, body: page({ title: `Report card: ${pupil.name}`, body }), headers: { 'content-type': 'text/html; charset=utf-8' } };
  });
}

module.exports = { registerGradebook };
