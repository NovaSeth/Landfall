'use strict';
const crypto = require('node:crypto');
const { fields } = require('../lib/body.js');
const { canSee, canDecide } = require('../lib/access.js');
const { pageQuery, paginate } = require('../lib/paging.js');
const { isDate, dateIn, addDays, daysBetween } = require('../lib/dates.js');
const { notFound, forbidden, invalidState, invalid } = require('../lib/problems.js');

const TABLE = 'leave_requests';
const TYPES = ['vacation', 'sick', 'unpaid'];
const STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled'];
const MAX_DAYS = 30;
const SICK_BACKDATE_DAYS = 14;

const present = (r) => ({
  id: r.id,
  employeeId: r.employeeId,
  type: r.type,
  startDate: r.startDate,
  endDate: r.endDate,
  days: daysBetween(r.startDate, r.endDate) + 1,
  note: r.note ?? null,
  status: r.status,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  submittedAt: r.submittedAt ?? null,
  decidedBy: r.decidedBy ?? null,
  decidedAt: r.decidedAt ?? null,
  decisionReason: r.decisionReason ?? null,
});

// Checks the editable fields of a body. Only these fields are ever taken from a body; with `partial`, absent ones keep
// the values of `current`.
function readFields(ctx, body, current, { partial = false } = {}) {
  const f = fields();
  const has = (name) => !partial || body[name] !== undefined;
  const next = { ...current };
  if (has('type')) next.type = f.oneOf(body.type, '/type', TYPES);
  if (has('startDate')) next.startDate = isDate(body.startDate) ? body.startDate : f.fail('/startDate', 'must be a date YYYY-MM-DD');
  if (has('endDate')) next.endDate = isDate(body.endDate) ? body.endDate : f.fail('/endDate', 'must be a date YYYY-MM-DD');
  if (has('note')) next.note = f.text(body.note, '/note', { required: false });
  f.done();

  const today = dateIn(ctx.deps.config.timeZone, ctx.deps.clock.now());
  const earliest = next.type === 'sick' ? addDays(today, -SICK_BACKDATE_DAYS) : today;
  const errors = [];
  if (next.startDate < earliest) errors.push({ pointer: '/startDate', detail: next.type === 'sick' ? `must be ${earliest} or later` : 'must not be in the past' });
  if (next.endDate < next.startDate) errors.push({ pointer: '/endDate', detail: 'must not be before startDate' });
  else if (daysBetween(next.startDate, next.endDate) + 1 > MAX_DAYS) errors.push({ pointer: '/endDate', detail: `a request covers at most ${MAX_DAYS} days` });
  if (errors.length) throw invalid(errors);
  return { type: next.type, startDate: next.startDate, endDate: next.endDate, note: next.note ?? null };
}

// The request if the actor may see it; 404 otherwise (whether it exists or not).
async function visible(ctx, actor) {
  const record = await ctx.deps.store.get(TABLE, ctx.params.id);
  if (!record || !canSee(ctx.deps.directory, actor, record.employeeId)) throw notFound();
  return record;
}

// Moves a request from one of the `from` statuses, with compare-and-set on its version: of two simultaneous changes,
// the second finds the version moved on and gets 409.
async function move(ctx, record, from, changes, verb, actor) {
  if (!from.includes(record.status)) throw invalidState(`the request is ${record.status}`);
  const updated = await ctx.deps.store.update(TABLE, record.id, { ...changes, updatedAt: ctx.now() }, { ifVersion: record.version });
  if (!updated) throw invalidState('the request was changed meanwhile; reload it');
  ctx.deps.logger.info(`leave_request.${verb}`, { id: record.id, actorId: actor.id });
  return { status: 200, body: present(updated) };
}

async function create(ctx) {
  const actor = ctx.actor();
  const body = await ctx.body();
  const values = readFields(ctx, body, {});
  const now = ctx.now();
  const record = await ctx.deps.store.insert(TABLE, { id: crypto.randomUUID(), employeeId: actor.id, ...values, status: 'draft', createdAt: now, updatedAt: now });
  ctx.deps.logger.info('leave_request.created', { id: record.id, actorId: actor.id });
  return { status: 201, body: present(record) };
}

async function list(ctx) {
  const actor = ctx.actor();
  const paging = pageQuery(ctx.query);
  const where = {};
  if (ctx.query.has('status')) {
    const status = ctx.query.get('status');
    if (!STATUSES.includes(status)) throw invalid([{ pointer: '?status', detail: `must be one of ${STATUSES.join(', ')}` }]);
    where.status = status;
  }
  if (ctx.query.has('employeeId')) where.employeeId = ctx.query.get('employeeId');
  const records = (await ctx.deps.store.list(TABLE, where)).filter((r) => canSee(ctx.deps.directory, actor, r.employeeId));
  return { status: 200, body: paginate(records, paging, present) };
}

async function show(ctx) {
  const actor = ctx.actor();
  return { status: 200, body: present(await visible(ctx, actor)) };
}

async function edit(ctx) {
  const actor = ctx.actor();
  const record = await visible(ctx, actor);
  if (record.employeeId !== actor.id) throw forbidden('only the employee who made the request can change it');
  const body = await ctx.body();
  if (record.status !== 'draft') throw invalidState(`the request is ${record.status}`);
  const values = readFields(ctx, body, record, { partial: true });
  return move(ctx, record, ['draft'], values, 'edited', actor);
}

async function submit(ctx) {
  const actor = ctx.actor();
  const record = await visible(ctx, actor);
  if (record.employeeId !== actor.id) throw forbidden('only the employee who made the request can submit it');
  return move(ctx, record, ['draft'], { status: 'submitted', submittedAt: ctx.now() }, 'submitted', actor);
}

async function decide(ctx, outcome) {
  const actor = ctx.actor();
  const record = await visible(ctx, actor);
  if (!canDecide(ctx.deps.directory, actor, record.employeeId)) throw forbidden('only the employee\'s manager or hr can decide, and never on their own request');
  let reason = null;
  if (outcome === 'rejected') {
    const body = await ctx.body();
    const f = fields();
    reason = f.text(body.reason, '/reason');
    f.done();
  }
  return move(ctx, record, ['submitted'], { status: outcome, decidedBy: actor.id, decidedAt: ctx.now(), decisionReason: reason }, outcome, actor);
}

async function cancel(ctx) {
  const actor = ctx.actor();
  const record = await visible(ctx, actor);
  if (record.employeeId !== actor.id) throw forbidden('only the employee who made the request can cancel it');
  return move(ctx, record, ['draft', 'submitted'], { status: 'cancelled' }, 'cancelled', actor);
}

function register(route) {
  route('POST', '/leave-requests', create);
  route('GET', '/leave-requests', list);
  route('GET', '/leave-requests/:id', show);
  route('PATCH', '/leave-requests/:id', edit);
  route('POST', '/leave-requests/:id/submit', submit);
  route('POST', '/leave-requests/:id/approve', (ctx) => decide(ctx, 'approved'));
  route('POST', '/leave-requests/:id/reject', (ctx) => decide(ctx, 'rejected'));
  route('POST', '/leave-requests/:id/cancel', cancel);
}

module.exports = { register };
