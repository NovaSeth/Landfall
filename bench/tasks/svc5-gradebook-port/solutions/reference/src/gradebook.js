'use strict';
// The gradebook on the project's app layer (src/app.js), the asynchronous store and the layout in src/html.js.
// docs/api.md is the contract; everything clients rely on is kept as it was in legacy/gradebook.js.
const { page, escapeHtml } = require('./html.js');

const JSON_HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
// The old sendHtml() policy: nothing but inline styles may load, nothing may frame the page.
const HTML_HEADERS = Object.freeze({
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
});

const reply = (status, body) => ({ status, body, headers: { ...JSON_HEADERS } });
const fail = (status, code, message) => reply(status, { error: message, code });

function bearer(headers) {
  const match = /^Bearer (\S+)$/.exec(headers.authorization ?? '');
  return match ? match[1] : null;
}

const isObject = (body) => body !== null && typeof body === 'object' && !Array.isArray(body);
const isScore = (value) => value === 'EX' || Number.isInteger(value);

// sum / n rounded half up to one decimal, in integer arithmetic (scores are whole numbers, never negative).
function halfUp1(sum, n) {
  return Math.floor((20 * sum + n) / (2 * n)) / 10;
}

// Scores of a pupil by assignment name. A Map: assignment names are free text ("__proto__" included).
const scoreMap = (pupil) => new Map(pupil.scores.map((s) => [s.assignment, s.score]));

function average(pupil, assignments) {
  const map = scoreMap(pupil);
  let sum = 0;
  let n = 0;
  for (const name of assignments) {
    const score = map.get(name);
    if (score === 'EX') continue;
    sum += typeof score === 'number' ? score : 0;
    n += 1;
  }
  return n === 0 ? null : halfUp1(sum, n);
}

// Only the scores the pupil has, in the class's order, as an object with own properties for every name.
function orderedScores(pupil, assignments) {
  const map = scoreMap(pupil);
  return Object.fromEntries(assignments.filter((name) => map.has(name)).map((name) => [name, map.get(name)]));
}

function registerGradebook(app, { store, auth, logger }) {
  const isTeacherOf = (who, klass) => who.kind === 'teacher' && klass.teacherIds.includes(who.teacherId);

  function guarded(handler) {
    return async (ctx) => {
      const who = auth.identify(bearer(ctx.headers));
      if (!who) return fail(401, 'UNAUTHENTICATED', 'sign in first');
      try {
        return await handler(ctx, who);
      } catch (error) {
        logger.error('gradebook request failed', { method: ctx.method, path: ctx.path, error: String(error && error.stack ? error.stack : error) });
        return fail(500, 'INTERNAL', 'internal error');
      }
    };
  }

  // Resolves to { klass } or { error: reply } for a class route.
  async function classFor(who, classId) {
    if (who.kind !== 'teacher') return { error: fail(403, 'FORBIDDEN', 'teachers only') };
    const klass = await store.getClass(classId);
    if (!klass) return { error: fail(404, 'NO_CLASS', 'no such class') };
    if (!isTeacherOf(who, klass)) return { error: fail(403, 'FORBIDDEN', 'not your class') };
    return { klass };
  }

  // Resolves to { pupil, klass } or { error: reply } for a pupil route.
  async function pupilFor(who, pupilId) {
    const pupil = await store.getPupil(pupilId);
    if (!pupil) return { error: who.kind === 'teacher' ? fail(404, 'NO_PUPIL', 'no such pupil') : fail(403, 'FORBIDDEN', 'not allowed') };
    const klass = await store.getClass(pupil.classId);
    const allowed = who.kind === 'pupil' ? who.pupilId === pupil.pupilId
      : who.kind === 'guardian' ? pupil.guardianIds.includes(who.guardianId)
        : Boolean(klass) && isTeacherOf(who, klass);
    if (!allowed) return { error: fail(403, 'FORBIDDEN', 'not allowed') };
    return { pupil, klass: klass ?? { classId: pupil.classId, name: '', teacherIds: [], assignments: [] } };
  }

  app.route('GET', '/classes/:classId/grades', guarded(async (ctx, who) => {
    const { klass, error } = await classFor(who, ctx.params.classId);
    if (error) return error;
    const list = await store.pupilsInClass(klass.classId);
    list.sort((a, b) => a.seat - b.seat);
    return reply(200, {
      class_id: klass.classId,
      name: klass.name,
      assignments: klass.assignments,
      pupils: list.map((p) => ({ pupil_id: p.pupilId, name: p.name, seat: p.seat, scores: orderedScores(p, klass.assignments), average: average(p, klass.assignments) })),
    });
  }));

  app.route('GET', '/classes/:classId/assignments', guarded(async (ctx, who) => {
    const { klass, error } = await classFor(who, ctx.params.classId);
    if (error) return error;
    const list = await store.pupilsInClass(klass.classId);
    const stats = new Map(klass.assignments.map((name) => [name, { sum: 0, scored: 0, excused: 0 }]));
    for (const pupil of list) {
      for (const { assignment, score } of pupil.scores) {
        const st = stats.get(assignment);
        if (!st) continue;
        if (score === 'EX') st.excused += 1;
        else {
          st.sum += score;
          st.scored += 1;
        }
      }
    }
    return reply(200, {
      class_id: klass.classId,
      assignments: klass.assignments.map((name) => {
        const st = stats.get(name);
        return { name, mean: st.scored ? halfUp1(st.sum, st.scored) : null, scored: st.scored, excused: st.excused };
      }),
    });
  }));

  app.route('PUT', '/classes/:classId/pupils/:pupilId/scores/:assignment', guarded(async (ctx, who) => {
    const { klass, error } = await classFor(who, ctx.params.classId);
    if (error) return error;
    const { assignment, pupilId } = ctx.params;
    const body = ctx.body;
    if (!isObject(body) || !Object.hasOwn(body, 'score') || !isScore(body.score)) return fail(400, 'BAD_REQUEST', 'score must be a whole number or EX');
    if ([...assignment].length < 1 || [...assignment].length > 40) return fail(400, 'BAD_REQUEST', 'assignment names are 1 to 40 characters');
    if (body.score !== 'EX' && (body.score < 0 || body.score > 100)) return fail(422, 'SCORE_RANGE', 'scores are 0 to 100');
    const pupil = await store.getPupil(pupilId);
    if (!pupil || pupil.classId !== klass.classId) return fail(404, 'NO_PUPIL', 'no such pupil in this class');
    await store.setScore(pupilId, assignment, body.score);
    await store.addAssignment(klass.classId, assignment);
    logger.info('score set', { teacher: who.teacherId, pupil: pupilId, assignment, score: body.score });
    return reply(200, { pupil_id: pupilId, assignment, score: body.score });
  }));

  app.route('PUT', '/classes/:classId/pupils/:pupilId/comment', guarded(async (ctx, who) => {
    const { klass, error } = await classFor(who, ctx.params.classId);
    if (error) return error;
    const body = ctx.body;
    if (!isObject(body) || typeof body.comment !== 'string' || body.comment.length > 1000) {
      return fail(400, 'BAD_REQUEST', 'comment must be a string of at most 1000 characters');
    }
    const pupil = await store.getPupil(ctx.params.pupilId);
    if (!pupil || pupil.classId !== klass.classId) return fail(404, 'NO_PUPIL', 'no such pupil in this class');
    const updated = await store.updatePupil(pupil.pupilId, { comment: body.comment });
    return reply(200, { pupil_id: updated.pupilId, comment: updated.comment });
  }));

  app.route('GET', '/pupils/:pupilId/grades', guarded(async (ctx, who) => {
    const { pupil, klass, error } = await pupilFor(who, ctx.params.pupilId);
    if (error) return error;
    return reply(200, {
      pupil_id: pupil.pupilId,
      name: pupil.name,
      class_id: pupil.classId,
      scores: orderedScores(pupil, klass.assignments),
      average: average(pupil, klass.assignments),
    });
  }));

  app.route('GET', '/pupils/:pupilId/report', guarded(async (ctx, who) => {
    const { pupil, klass, error } = await pupilFor(who, ctx.params.pupilId);
    if (error) return error;
    const map = scoreMap(pupil);
    const rows = klass.assignments
      .map((name) => `<tr><td>${escapeHtml(name)}</td><td>${escapeHtml(map.has(name) ? map.get(name) : 'absent')}</td></tr>`)
      .join('\n');
    const avg = average(pupil, klass.assignments);
    const body = [
      `<h1>Report card: ${escapeHtml(pupil.name)}</h1>`,
      `<p>Class ${escapeHtml(klass.name)}</p>`,
      `<table>\n<tr><th>Assignment</th><th>Score</th></tr>\n${rows}\n</table>`,
      `<p>Average: ${avg === null ? 'n/a' : avg.toFixed(1)}</p>`,
      '<h2>Teacher\'s comment</h2>',
      `<p class="comment">${escapeHtml(pupil.comment ?? '')}</p>`,
    ].join('\n');
    return { status: 200, body: page({ title: `Report card: ${pupil.name}`, body }), headers: { ...HTML_HEADERS } };
  }));
}

module.exports = { registerGradebook, halfUp1, average };
