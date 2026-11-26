'use strict';
// LEGACY. Weekly timesheets as they ran on the old stack: hand-rolled routing on node:http and the callback sheet
// table (db.loadSheet / db.saveSheet / db.listSheets, which read and wrote whole rows synchronously). It is being
// replaced by src/timesheets.js on the new router and store; delete after the switch.
//
//   const handle = legacyTimesheets({ db, org, clock });
//   http.createServer((req, res) => handle(req, res, userFromToken(req), () => notFound(res)));

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PROJECT = /^([A-Za-z0-9]+[ -]?)+$/;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const fail = (res, status, code, message) => send(res, status, { error: { code, message } });

function readJson(req, cb) {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    if (!raw) return cb(null, undefined);
    try { cb(null, JSON.parse(raw)); } catch (e) { cb(e); }
  });
}

// "2026-03-02" -> days since the epoch, or null when it is not a real day.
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

function emptySheet(employee, week) {
  return { employee, week, status: 'draft', entries: [], nextEntryId: 1, note: null, submittedAt: null, approvedBy: null, approvedAt: null, returnReason: null };
}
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

module.exports = function legacyTimesheets({ db, org, clock }) {
  // The org chart, indexed once at startup (the HR client is slow).
  const teams = new Map();
  for (const person of org.everyone()) {
    const manager = org.managerOf(person);
    if (manager === null) continue;
    if (!teams.has(manager)) teams.set(manager, new Set());
    teams.get(manager).add(person);
  }
  const canApprove = (user, employee) => user.admin === true || (teams.get(user.id)?.has(employee) ?? false);
  const iso = () => new Date(clock.now()).toISOString();

  function withWeek(res, week, cb) {
    const n = dayNumber(week);
    if (n === null) return fail(res, 400, 'BAD_INPUT', 'week must be YYYY-MM-DD');
    if (!isMonday(n)) return fail(res, 400, 'NOT_A_MONDAY', 'a week is named by its Monday');
    return cb(n);
  }
  function load(res, employee, week, cb) {
    db.loadSheet(employee, week, (err, sheet) => {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      return cb(sheet || emptySheet(employee, week));
    });
  }
  function save(res, sheet, status) {
    db.saveSheet(sheet, (err) => {
      if (err) return fail(res, 500, 'INTERNAL', err.message);
      return send(res, status, view(sheet));
    });
  }

  return function handle(req, res, user, next) {
    const path = req.url.split('?')[0];
    let m;
    if (!/^\/(timesheets|team|approvals)(\/|$)/.test(path)) return next();
    if (!user) return fail(res, 401, 'UNAUTHENTICATED', 'sign in first');

    if (req.method === 'GET' && (m = /^\/timesheets\/([^/]+)$/.exec(path))) {
      return withWeek(res, m[1], () => load(res, user.id, m[1], (sheet) => send(res, 200, view(sheet))));
    }

    if (req.method === 'POST' && (m = /^\/timesheets\/([^/]+)\/entries$/.exec(path))) {
      return withWeek(res, m[1], (weekNo) => readJson(req, (err, body) => {
        if (err || !body) return fail(res, 400, 'BAD_INPUT', 'invalid JSON body');
        const dayNo = typeof body.day === 'string' ? dayNumber(body.day) : null;
        if (dayNo === null || dayNo < weekNo || dayNo > weekNo + 6) return fail(res, 400, 'BAD_INPUT', 'day must be a day of this week');
        if (typeof body.hours !== 'number' || !(body.hours > 0) || body.hours > 24) return fail(res, 400, 'BAD_INPUT', 'hours must be more than 0 and at most 24');
        const hours = roundQuarter(body.hours);
        if (hours === 0) return fail(res, 400, 'BAD_INPUT', 'hours round to 0');
        if (typeof body.project !== 'string' || body.project.length < 1 || body.project.length > 40 || !PROJECT.test(body.project)) return fail(res, 400, 'BAD_INPUT', 'project must be 1 to 40 letters, digits, spaces and hyphens');
        return load(res, user.id, m[1], (sheet) => {
          if (!editable(sheet)) return fail(res, 423, 'LOCKED', `the sheet is ${sheet.status}`);
          sheet.entries.push({ id: sheet.nextEntryId++, day: body.day, hours, project: body.project });
          return save(res, sheet, 201);
        });
      }));
    }

    if (req.method === 'DELETE' && (m = /^\/timesheets\/([^/]+)\/entries\/([^/]+)$/.exec(path))) {
      return withWeek(res, m[1], () => load(res, user.id, m[1], (sheet) => {
        const i = sheet.entries.findIndex((e) => String(e.id) === m[2]);
        if (i < 0) return fail(res, 404, 'NOT_FOUND', 'no such entry');
        if (!editable(sheet)) return fail(res, 423, 'LOCKED', `the sheet is ${sheet.status}`);
        sheet.entries.splice(i, 1);
        return save(res, sheet, 200);
      }));
    }

    if (req.method === 'POST' && (m = /^\/timesheets\/([^/]+)\/submit$/.exec(path))) {
      return withWeek(res, m[1], () => readJson(req, (err, body) => {
        if (err) return fail(res, 400, 'BAD_INPUT', 'invalid JSON body');
        if (body !== undefined && (typeof body !== 'object' || body === null || (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 200)))) {
          return fail(res, 400, 'BAD_INPUT', 'note must be at most 200 characters');
        }
        return load(res, user.id, m[1], (sheet) => {
          if (!editable(sheet)) return fail(res, 423, 'LOCKED', `the sheet is ${sheet.status}`);
          if (sheet.entries.length === 0) return fail(res, 422, 'EMPTY_SHEET', 'add hours first');
          Object.assign(sheet, body || {}, { status: 'submitted', submittedAt: iso(), returnReason: null });
          return save(res, sheet, 200);
        });
      }));
    }

    if (req.method === 'GET' && path === '/approvals') {
      return db.listSheets({ status: 'submitted' }, (err, sheets) => {
        if (err) return fail(res, 500, 'INTERNAL', err.message);
        const mine = sheets.filter((s) => canApprove(user, s.employee));
        mine.sort((a, b) => (a.week !== b.week ? (a.week < b.week ? -1 : 1) : a.employee < b.employee ? -1 : a.employee > b.employee ? 1 : 0));
        return send(res, 200, { approvals: mine.map((s) => ({ employee: s.employee, week: s.week, total_hours: view(s).total_hours, submittedAt: s.submittedAt })) });
      });
    }

    if ((m = /^\/team\/([^/]+)\/timesheets\/([^/]+)(?:\/(approve|return))?$/.exec(path))) {
      const employee = decodeURIComponent(m[1]);
      const action = m[3];
      if ((action && req.method !== 'POST') || (!action && req.method !== 'GET')) return next();
      return withWeek(res, m[2], () => {
        if (!canApprove(user, employee)) return fail(res, 403, 'FORBIDDEN', 'not your team');
        if (!action) return load(res, employee, m[2], (sheet) => send(res, 200, view(sheet)));
        return readJson(req, (err, body) => {
          if (err) return fail(res, 400, 'BAD_INPUT', 'invalid JSON body');
          const reason = body && body.reason;
          if (action === 'return' && (typeof reason !== 'string' || reason.length < 1 || reason.length > 200)) return fail(res, 400, 'BAD_INPUT', 'a reason of 1 to 200 characters is required');
          return load(res, employee, m[2], (sheet) => {
            if (sheet.status !== 'submitted') return fail(res, 409, 'NOT_SUBMITTED', `the sheet is ${sheet.status}`);
            if (action === 'approve') Object.assign(sheet, { status: 'approved', approvedBy: user.id, approvedAt: iso() });
            else Object.assign(sheet, { status: 'returned', returnReason: reason });
            return save(res, sheet, 200);
          });
        });
      });
    }

    return next();
  };
};
