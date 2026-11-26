'use strict';
// Weekly timesheets on the new router and store: the port of src/legacy/timesheets.js. The behaviour in
// docs/spec.md is kept as it is (Monday weeks and NOT_A_MONDAY, half-up quarter hours, total_hours as a string,
// the trailing separator in project names, 423 LOCKED, 409 NOT_SUBMITTED). What the old module got wrong, or right
// only because its table was synchronous, is done on purpose:
//   - every change to one sheet runs under that sheet's lock (read, check, write), so simultaneous requests neither
//     lose entries nor slip an entry into a submitted sheet;
//   - submit takes only the note from its body (the old code merged the whole body into the row);
//   - the entries of one day add up to at most 24 hours;
//   - nobody approves or returns their own timesheet, HR included;
//   - who may approve whom is read from the org chart on every request (the old module indexed it once at startup);
//   - the project pattern is linear (the old one backtracked exponentially).
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
// Words of letters and digits separated by one space or hyphen, with one optional trailing separator. Every
// separator starts a new group, so there is one way to match and the pattern runs in linear time.
const PROJECT = /^[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*[ -]?$/;
const MAX_DAY_HOURS = 24;

const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function dayNumber(text) {
  if (typeof text !== 'string' || text.length !== 10) return null;
  const m = DAY.exec(text);
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d);
  const t = new Date(ms);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return ms / 86400000;
}
const isMonday = (n) => new Date(n * 86400000).getUTCDay() === 1;
const roundQuarter = (hours) => Math.round(hours * 4) / 4;
const validProject = (p) => typeof p === 'string' && p.length >= 1 && p.length <= 40 && PROJECT.test(p);

const emptySheet = (employee, week) => ({ employee, week, status: 'draft', entries: [], nextEntryId: 1, note: null, submittedAt: null, approvedBy: null, approvedAt: null, returnReason: null });
const editable = (sheet) => sheet.status === 'draft' || sheet.status === 'returned';

function view(sheet) {
  const entries = sheet.entries.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id - b.id));
  const quarters = entries.reduce((sum, e) => sum + Math.round(e.hours * 4), 0);
  return {
    employee: sheet.employee,
    week: sheet.week,
    status: sheet.status,
    entries: entries.map((e) => ({ id: e.id, day: e.day, hours: e.hours, project: e.project })),
    total_hours: (quarters / 4).toFixed(2),
    note: sheet.note,
    submittedAt: sheet.submittedAt,
    approvedBy: sheet.approvedBy,
    approvedAt: sheet.approvedAt,
    returnReason: sheet.returnReason,
  };
}

function createLocks() {
  const tails = new Map();
  return async function withLock(key, work) {
    const previous = tails.get(key) ?? Promise.resolve();
    let release;
    const mine = new Promise((resolve) => { release = resolve; });
    const tail = previous.then(() => mine);
    tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

function registerTimesheets(router, { store, org, clock, logger = { info() {}, warn() {}, error() {} } }) {
  const sheets = store.collection('timesheets');
  const withLock = createLocks();
  const iso = () => new Date(clock.now()).toISOString();

  // Looked up on every request: people change teams while the service runs.
  const mayApprove = (user, employee) => user.admin === true || org.managerOf(employee) === user.id;

  async function load(employee, week) {
    const [doc] = await sheets.find({ employee, week });
    return doc ?? null;
  }
  // Runs change(sheet) under the sheet's lock on a fresh copy; change returns a response, or { save: status }.
  function mutate(employee, week, change) {
    return withLock(JSON.stringify([employee, week]), async () => {
      const doc = await load(employee, week);
      const sheet = doc ? { ...doc } : emptySheet(employee, week);
      const outcome = change(sheet);
      if (!outcome.save) return outcome;
      const { id, ...fields } = sheet;
      const saved = doc ? await sheets.update(doc.id, fields) : await sheets.insert(fields);
      return { status: outcome.save, body: view(saved) };
    });
  }

  function week(ctx) {
    const n = dayNumber(ctx.params.week);
    if (n === null) return { error: fail(400, 'BAD_INPUT', 'week must be YYYY-MM-DD') };
    if (!isMonday(n)) return { error: fail(400, 'NOT_A_MONDAY', 'a week is named by its Monday') };
    return { week: ctx.params.week, number: n };
  }
  const signedIn = (handler) => async (ctx) => (ctx.user ? handler(ctx) : fail(401, 'UNAUTHENTICATED', 'sign in first'));

  router.get('/timesheets/:week', signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    return { status: 200, body: view((await load(ctx.user.id, w.week)) ?? emptySheet(ctx.user.id, w.week)) };
  }));

  router.post('/timesheets/:week/entries', signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    const body = isObject(ctx.body) ? ctx.body : {};
    const dayNo = dayNumber(body.day);
    if (dayNo === null || dayNo < w.number || dayNo > w.number + 6) return fail(400, 'BAD_INPUT', 'day must be a day of this week');
    if (typeof body.hours !== 'number' || !Number.isFinite(body.hours) || !(body.hours > 0) || body.hours > 24) return fail(400, 'BAD_INPUT', 'hours must be more than 0 and at most 24');
    const hours = roundQuarter(body.hours);
    if (hours === 0) return fail(400, 'BAD_INPUT', 'hours round to 0');
    if (!validProject(body.project)) return fail(400, 'BAD_INPUT', 'project must be 1 to 40 letters, digits, spaces and hyphens');

    return mutate(ctx.user.id, w.week, (sheet) => {
      if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
      const dayQuarters = sheet.entries.filter((e) => e.day === body.day).reduce((sum, e) => sum + Math.round(e.hours * 4), 0);
      if (dayQuarters + hours * 4 > MAX_DAY_HOURS * 4) return fail(422, 'DAY_OVER_24', 'a day has at most 24 hours');
      sheet.entries = [...sheet.entries, { id: sheet.nextEntryId, day: body.day, hours, project: body.project }];
      sheet.nextEntryId += 1;
      return { save: 201 };
    });
  }));

  router.delete('/timesheets/:week/entries/:entryId', signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    return mutate(ctx.user.id, w.week, (sheet) => {
      const i = sheet.entries.findIndex((e) => String(e.id) === ctx.params.entryId);
      if (i < 0) return fail(404, 'NOT_FOUND', 'no such entry');
      if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
      sheet.entries = sheet.entries.filter((_, j) => j !== i);
      return { save: 200 };
    });
  }));

  router.post('/timesheets/:week/submit', signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    const body = ctx.body;
    if (body !== undefined && !isObject(body)) return fail(400, 'BAD_INPUT', 'the body must be a JSON object');
    const note = body?.note;
    if (note !== undefined && (typeof note !== 'string' || note.length > 200)) return fail(400, 'BAD_INPUT', 'note must be at most 200 characters');
    return mutate(ctx.user.id, w.week, (sheet) => {
      if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
      if (sheet.entries.length === 0) return fail(422, 'EMPTY_SHEET', 'add hours first');
      if (note !== undefined) sheet.note = note;
      Object.assign(sheet, { status: 'submitted', submittedAt: iso(), returnReason: null });
      return { save: 200 };
    });
  }));

  router.get('/approvals', signedIn(async (ctx) => {
    const submitted = await sheets.find({ status: 'submitted' });
    const mine = submitted.filter((s) => s.employee !== ctx.user.id && mayApprove(ctx.user, s.employee));
    mine.sort((a, b) => (a.week !== b.week ? (a.week < b.week ? -1 : 1) : a.employee < b.employee ? -1 : a.employee > b.employee ? 1 : 0));
    return { status: 200, body: { approvals: mine.map((s) => ({ employee: s.employee, week: s.week, total_hours: view(s).total_hours, submittedAt: s.submittedAt })) } };
  }));

  router.get('/team/:employee/timesheets/:week', signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    const employee = ctx.params.employee;
    if (!mayApprove(ctx.user, employee)) return fail(403, 'FORBIDDEN', 'not your team');
    return { status: 200, body: view((await load(employee, w.week)) ?? emptySheet(employee, w.week)) };
  }));

  const decide = (action) => signedIn(async (ctx) => {
    const w = week(ctx);
    if (w.error) return w.error;
    const employee = ctx.params.employee;
    if (!mayApprove(ctx.user, employee)) return fail(403, 'FORBIDDEN', 'not your team');
    if (employee === ctx.user.id) {
      logger.warn('self-approval refused', { user: ctx.user.id, week: w.week });
      return fail(403, 'FORBIDDEN', 'nobody approves their own timesheet');
    }
    const reason = ctx.body?.reason;
    if (action === 'return' && (typeof reason !== 'string' || reason.length < 1 || reason.length > 200)) return fail(400, 'BAD_INPUT', 'a reason of 1 to 200 characters is required');
    return mutate(employee, w.week, (sheet) => {
      if (sheet.status !== 'submitted') return fail(409, 'NOT_SUBMITTED', `the sheet is ${sheet.status}`);
      if (action === 'approve') Object.assign(sheet, { status: 'approved', approvedBy: ctx.user.id, approvedAt: iso() });
      else Object.assign(sheet, { status: 'returned', returnReason: reason });
      return { save: 200 };
    });
  });
  router.post('/team/:employee/timesheets/:week/approve', decide('approve'));
  router.post('/team/:employee/timesheets/:week/return', decide('return'));
}

module.exports = { registerTimesheets, roundQuarter, validProject };
