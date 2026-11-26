'use strict';
const crypto = require('node:crypto');
const { fields } = require('../lib/body.js');
const { canSee, canDecide, hasRole } = require('../lib/access.js');
const { pageQuery, paginate } = require('../lib/paging.js');
const { isDate, dateIn, addDays } = require('../lib/dates.js');
const { notFound, forbidden, invalidState, invalid } = require('../lib/problems.js');

const TABLE = 'expense_claims';
const CATEGORIES = ['travel', 'meals', 'lodging', 'equipment', 'other'];
const STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled', 'paid'];
const MAX_LINES = 50;
const MAX_TITLE = 200;
const MAX_BACKDATE_DAYS = 90;
// One line is at most 1,000,000.00 EUR; with at most 50 lines the total stays far inside the safe integer range.
const MAX_LINE_CENTS = 100_000_000;

const present = (c) => ({
  id: c.id,
  employeeId: c.employeeId,
  title: c.title,
  lines: c.lines.map((l) => ({ date: l.date, category: l.category, description: l.description, amountCents: l.amountCents })),
  totalCents: c.totalCents,
  status: c.status,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
  submittedAt: c.submittedAt ?? null,
  decidedBy: c.decidedBy ?? null,
  decidedAt: c.decidedAt ?? null,
  decisionReason: c.decisionReason ?? null,
  paidBy: c.paidBy ?? null,
  paidAt: c.paidAt ?? null,
});

// Finance sees every claim (it pays them); otherwise the house rule applies.
const mayRead = (ctx, actor, claim) => hasRole(actor, 'finance') || canSee(ctx.deps.directory, actor, claim.employeeId);

// Only title and lines are ever read from a body. With `partial`, absent ones keep their values.
function readFields(ctx, body, current, { partial = false } = {}) {
  const f = fields();
  const has = (name) => !partial || body[name] !== undefined;
  let { title, lines } = current;
  if (has('title')) title = f.text(body.title, '/title', { max: MAX_TITLE });
  if (has('lines')) {
    if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > MAX_LINES) {
      f.fail('/lines', `must be a list of 1 to ${MAX_LINES} lines`);
    } else {
      const today = dateIn(ctx.deps.config.timeZone, ctx.deps.clock.now());
      const earliest = addDays(today, -MAX_BACKDATE_DAYS);
      lines = body.lines.map((line, i) => {
        const at = `/lines/${i}`;
        if (line === null || typeof line !== 'object' || Array.isArray(line)) return f.fail(at, 'must be an object');
        let date = line.date;
        if (!isDate(date)) date = f.fail(`${at}/date`, 'must be a date YYYY-MM-DD');
        else if (date > today) date = f.fail(`${at}/date`, 'must not be in the future');
        else if (date < earliest) date = f.fail(`${at}/date`, `must be ${earliest} or later`);
        const category = f.oneOf(line.category, `${at}/category`, CATEGORIES);
        const description = f.text(line.description, `${at}/description`);
        let amountCents = line.amountCents;
        if (!Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > MAX_LINE_CENTS) {
          amountCents = f.fail(`${at}/amountCents`, `must be a whole number of cents from 1 to ${MAX_LINE_CENTS}`);
        }
        return { date, category, description, amountCents };
      });
    }
  }
  f.done();
  return { title, lines, totalCents: lines.reduce((sum, l) => sum + l.amountCents, 0) };
}

async function readable(ctx, actor) {
  const claim = await ctx.deps.store.get(TABLE, ctx.params.id);
  if (!claim || !mayRead(ctx, actor, claim)) throw notFound();
  return claim;
}

async function move(ctx, claim, from, changes, verb, actor) {
  if (!from.includes(claim.status)) throw invalidState(`the claim is ${claim.status}`);
  const updated = await ctx.deps.store.update(TABLE, claim.id, { ...changes, updatedAt: ctx.now() }, { ifVersion: claim.version });
  if (!updated) throw invalidState('the claim was changed meanwhile; reload it');
  ctx.deps.logger.info(`expense_claim.${verb}`, { id: claim.id, actorId: actor.id });
  return { status: 200, body: present(updated) };
}

async function create(ctx) {
  const actor = ctx.actor();
  const body = await ctx.body();
  const values = readFields(ctx, body, {});
  const now = ctx.now();
  const claim = await ctx.deps.store.insert(TABLE, { id: crypto.randomUUID(), employeeId: actor.id, ...values, status: 'draft', createdAt: now, updatedAt: now });
  ctx.deps.logger.info('expense_claim.created', { id: claim.id, actorId: actor.id });
  return { status: 201, body: present(claim) };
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
  const claims = (await ctx.deps.store.list(TABLE, where)).filter((c) => mayRead(ctx, actor, c));
  return { status: 200, body: paginate(claims, paging, present) };
}

async function show(ctx) {
  const actor = ctx.actor();
  return { status: 200, body: present(await readable(ctx, actor)) };
}

const ownOnly = (actor, claim, what) => {
  if (claim.employeeId !== actor.id) throw forbidden(`only the employee who made the claim can ${what} it`);
};

async function edit(ctx) {
  const actor = ctx.actor();
  const claim = await readable(ctx, actor);
  ownOnly(actor, claim, 'change');
  const body = await ctx.body();
  if (claim.status !== 'draft') throw invalidState(`the claim is ${claim.status}`);
  return move(ctx, claim, ['draft'], readFields(ctx, body, claim, { partial: true }), 'edited', actor);
}

async function submit(ctx) {
  const actor = ctx.actor();
  const claim = await readable(ctx, actor);
  ownOnly(actor, claim, 'submit');
  return move(ctx, claim, ['draft'], { status: 'submitted', submittedAt: ctx.now() }, 'submitted', actor);
}

async function decide(ctx, outcome) {
  const actor = ctx.actor();
  const claim = await readable(ctx, actor);
  if (!canDecide(ctx.deps.directory, actor, claim.employeeId)) throw forbidden('only the employee\'s manager or hr can decide, and never on their own claim');
  let reason = null;
  if (outcome === 'rejected') {
    const body = await ctx.body();
    const f = fields();
    reason = f.text(body.reason, '/reason');
    f.done();
  }
  return move(ctx, claim, ['submitted'], { status: outcome, decidedBy: actor.id, decidedAt: ctx.now(), decisionReason: reason }, outcome, actor);
}

async function cancel(ctx) {
  const actor = ctx.actor();
  const claim = await readable(ctx, actor);
  ownOnly(actor, claim, 'cancel');
  return move(ctx, claim, ['draft', 'submitted'], { status: 'cancelled' }, 'cancelled', actor);
}

async function pay(ctx) {
  const actor = ctx.actor();
  const claim = await readable(ctx, actor);
  if (!hasRole(actor, 'finance')) throw forbidden('only finance marks claims paid');
  if (claim.employeeId === actor.id) throw forbidden('nobody pays out their own claim');
  return move(ctx, claim, ['approved'], { status: 'paid', paidBy: actor.id, paidAt: ctx.now() }, 'paid', actor);
}

function register(route) {
  route('POST', '/expense-claims', create);
  route('GET', '/expense-claims', list);
  route('GET', '/expense-claims/:id', show);
  route('PATCH', '/expense-claims/:id', edit);
  route('POST', '/expense-claims/:id/submit', submit);
  route('POST', '/expense-claims/:id/approve', (ctx) => decide(ctx, 'approved'));
  route('POST', '/expense-claims/:id/reject', (ctx) => decide(ctx, 'rejected'));
  route('POST', '/expense-claims/:id/cancel', cancel);
  route('POST', '/expense-claims/:id/pay', pay);
}

module.exports = { register };
