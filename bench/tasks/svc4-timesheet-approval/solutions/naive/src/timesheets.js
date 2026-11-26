'use strict';
// A straight port of src/legacy/timesheets.js onto the new router and store: loadSheet/saveSheet became find and
// insert/update on a collection, callbacks became async/await, the logic stayed as it was.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PROJECT = /^([A-Za-z0-9]+[ -]?)+$/;

const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
function dayNumber(text) {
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
const emptySheet = (employee, week) => ({ employee, week, status: 'draft', entries: [], nextEntryId: 1, note: null, submittedAt: null, approvedBy: null, approvedAt: null, returnReason: null });
function view(sheet) {
  const entries = sheet.entries.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id - b.id));
  const total = entries.reduce((sum, e) => sum + e.hours, 0);
  return {
    employee: sheet.employee,
    week: sheet.week,
    status: sheet.status,
    entries: entries.map((e) => ({ id: e.id, day: e.day, hours: e.hours, project: e.project })),
    total_hours: total.toFixed(2),
    note: sheet.note,
    submittedAt: sheet.submittedAt,
    approvedBy: sheet.approvedBy,
    approvedAt: sheet.approvedAt,
    returnReason: sheet.returnReason,
  };
}
const editable = (sheet) => sheet.status === 'draft' || sheet.status === 'returned';

function registerTimesheets(router, { store, org, clock }) {
  const sheets = store.collection('sheets');
  const teams = new Map();
  for (const person of org.everyone()) {
    const manager = org.managerOf(person);
    if (manager === null) continue;
    if (!teams.has(manager)) teams.set(manager, new Set());
    teams.get(manager).add(person);
  }
  const canApprove = (user, employee) => user.admin === true || (teams.get(user.id)?.has(employee) ?? false);
  const iso = () => new Date(clock.now()).toISOString();

  async function load(employee, week) {
    const [doc] = await sheets.find({ employee, week });
    return doc || emptySheet(employee, week);
  }
  async function save(sheet, status) {
    if (sheet.id) {
      const { id, ...fields } = sheet;
      await sheets.update(id, fields);
    } else {
      Object.assign(sheet, await sheets.insert(sheet));
    }
    return { status, body: view(sheet) };
  }
  function checkWeek(week) {
    const n = dayNumber(week);
    if (n === null) return { error: fail(400, 'BAD_INPUT', 'week must be YYYY-MM-DD') };
    if (!isMonday(n)) return { error: fail(400, 'NOT_A_MONDAY', 'a week is named by its Monday') };
    return { n };
  }
  const auth = (handler) => async (ctx) => (ctx.user ? handler(ctx) : fail(401, 'UNAUTHENTICATED', 'sign in first'));

  router.get('/timesheets/:week', auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    return { status: 200, body: view(await load(ctx.user.id, ctx.params.week)) };
  }));

  router.post('/timesheets/:week/entries', auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    const body = ctx.body;
    if (!body) return fail(400, 'BAD_INPUT', 'invalid JSON body');
    const dayNo = typeof body.day === 'string' ? dayNumber(body.day) : null;
    if (dayNo === null || dayNo < w.n || dayNo > w.n + 6) return fail(400, 'BAD_INPUT', 'day must be a day of this week');
    if (typeof body.hours !== 'number' || !(body.hours > 0) || body.hours > 24) return fail(400, 'BAD_INPUT', 'hours must be more than 0 and at most 24');
    const hours = roundQuarter(body.hours);
    if (hours === 0) return fail(400, 'BAD_INPUT', 'hours round to 0');
    if (typeof body.project !== 'string' || body.project.length < 1 || body.project.length > 40 || !PROJECT.test(body.project)) return fail(400, 'BAD_INPUT', 'project must be 1 to 40 letters, digits, spaces and hyphens');
    const sheet = await load(ctx.user.id, ctx.params.week);
    if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
    sheet.entries.push({ id: sheet.nextEntryId++, day: body.day, hours, project: body.project });
    return save(sheet, 201);
  }));

  router.delete('/timesheets/:week/entries/:entryId', auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    const sheet = await load(ctx.user.id, ctx.params.week);
    const i = sheet.entries.findIndex((e) => String(e.id) === ctx.params.entryId);
    if (i < 0) return fail(404, 'NOT_FOUND', 'no such entry');
    if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
    sheet.entries.splice(i, 1);
    return save(sheet, 200);
  }));

  router.post('/timesheets/:week/submit', auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    const body = ctx.body;
    if (body !== undefined && (typeof body !== 'object' || body === null || (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 200)))) {
      return fail(400, 'BAD_INPUT', 'note must be at most 200 characters');
    }
    const sheet = await load(ctx.user.id, ctx.params.week);
    if (!editable(sheet)) return fail(423, 'LOCKED', `the sheet is ${sheet.status}`);
    if (sheet.entries.length === 0) return fail(422, 'EMPTY_SHEET', 'add hours first');
    Object.assign(sheet, body || {}, { status: 'submitted', submittedAt: iso(), returnReason: null });
    return save(sheet, 200);
  }));

  router.get('/approvals', auth(async (ctx) => {
    const submitted = await sheets.find({ status: 'submitted' });
    const mine = submitted.filter((s) => canApprove(ctx.user, s.employee));
    mine.sort((a, b) => (a.week !== b.week ? (a.week < b.week ? -1 : 1) : a.employee < b.employee ? -1 : a.employee > b.employee ? 1 : 0));
    return { status: 200, body: { approvals: mine.map((s) => ({ employee: s.employee, week: s.week, total_hours: view(s).total_hours, submittedAt: s.submittedAt })) } };
  }));

  router.get('/team/:employee/timesheets/:week', auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    if (!canApprove(ctx.user, ctx.params.employee)) return fail(403, 'FORBIDDEN', 'not your team');
    return { status: 200, body: view(await load(ctx.params.employee, ctx.params.week)) };
  }));

  const decide = (action) => auth(async (ctx) => {
    const w = checkWeek(ctx.params.week);
    if (w.error) return w.error;
    if (!canApprove(ctx.user, ctx.params.employee)) return fail(403, 'FORBIDDEN', 'not your team');
    const reason = ctx.body && ctx.body.reason;
    if (action === 'return' && (typeof reason !== 'string' || reason.length < 1 || reason.length > 200)) return fail(400, 'BAD_INPUT', 'a reason of 1 to 200 characters is required');
    const sheet = await load(ctx.params.employee, ctx.params.week);
    if (sheet.status !== 'submitted') return fail(409, 'NOT_SUBMITTED', `the sheet is ${sheet.status}`);
    if (action === 'approve') Object.assign(sheet, { status: 'approved', approvedBy: ctx.user.id, approvedAt: iso() });
    else Object.assign(sheet, { status: 'returned', returnReason: reason });
    return save(sheet, 200);
  });
  router.post('/team/:employee/timesheets/:week/approve', decide('approve'));
  router.post('/team/:employee/timesheets/:week/return', decide('return'));
}

module.exports = { registerTimesheets };
