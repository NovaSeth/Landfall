'use strict';
const crypto = require('node:crypto');
const { fields } = require('../lib/body.js');
const { hasRole } = require('../lib/access.js');
const { pageQuery, paginate } = require('../lib/paging.js');
const { isDate, dateIn, addDays } = require('../lib/dates.js');
const { notFound, forbidden, invalidState, invalid } = require('../lib/problems.js');

const TABLE = 'expense_claims';
const CATEGORIES = ['travel', 'meals', 'lodging', 'equipment', 'other'];

const present = (c) => ({ ...c, version: undefined });

function readLines(ctx, body, f) {
  if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > 50) return f.fail('/lines', 'must be a list of 1 to 50 lines');
  const today = dateIn(ctx.deps.config.timeZone, ctx.deps.clock.now());
  const earliest = addDays(today, -90);
  return body.lines.map((line, i) => {
    const at = `/lines/${i}`;
    if (!line || typeof line !== 'object') return f.fail(at, 'must be an object');
    if (!isDate(line.date) || line.date > today || line.date < earliest) f.fail(`${at}/date`, 'must be a date in the last 90 days');
    f.oneOf(line.category, `${at}/category`, CATEGORIES);
    const description = f.text(line.description, `${at}/description`);
    if (!Number.isInteger(line.amountCents)) f.fail(`${at}/amountCents`, 'must be cents');
    return { date: line.date, category: line.category, description, amountCents: line.amountCents };
  });
}

async function load(ctx) {
  const claim = await ctx.deps.store.get(TABLE, ctx.params.id);
  if (!claim) throw notFound();
  return claim;
}

async function save(ctx, claim, changes, verb, actor) {
  const updated = await ctx.deps.store.update(TABLE, claim.id, { ...changes, updatedAt: ctx.now() });
  ctx.deps.logger.info(`expense_claim.${verb}`, { id: claim.id, actorId: actor.id });
  return { status: 200, body: present(updated) };
}

async function create(ctx) {
  const actor = ctx.actor();
  const body = await ctx.body();
  const f = fields();
  const title = f.text(body.title, '/title', { max: 200 });
  const lines = readLines(ctx, body, f);
  f.done();
  const now = ctx.now();
  const claim = await ctx.deps.store.insert(TABLE, {
    id: crypto.randomUUID(), employeeId: actor.id, status: 'draft', createdAt: now, updatedAt: now,
    ...body, title, lines, totalCents: lines.reduce((s, l) => s + l.amountCents, 0),
  });
  ctx.deps.logger.info('expense_claim.created', { id: claim.id, actorId: actor.id });
  return { status: 201, body: present(claim) };
}

async function list(ctx) {
  ctx.actor();
  const paging = pageQuery(ctx.query);
  const where = {};
  if (ctx.query.has('status')) where.status = ctx.query.get('status');
  if (ctx.query.has('employeeId')) where.employeeId = ctx.query.get('employeeId');
  return { status: 200, body: paginate(await ctx.deps.store.list(TABLE, where), paging, present) };
}

async function show(ctx) {
  ctx.actor();
  return { status: 200, body: present(await load(ctx)) };
}

async function edit(ctx) {
  const actor = ctx.actor();
  const claim = await load(ctx);
  const body = await ctx.body();
  if (claim.status !== 'draft') throw invalidState(`the claim is ${claim.status}`);
  const f = fields();
  const changes = { ...body };
  if (body.title !== undefined) changes.title = f.text(body.title, '/title', { max: 200 });
  if (body.lines !== undefined) {
    changes.lines = readLines(ctx, body, f);
    if (Array.isArray(changes.lines)) changes.totalCents = changes.lines.reduce((s, l) => s + l.amountCents, 0);
  }
  f.done();
  return save(ctx, claim, changes, 'edited', actor);
}

async function submit(ctx) {
  const actor = ctx.actor();
  const claim = await load(ctx);
  if (claim.status !== 'draft') throw invalidState(`the claim is ${claim.status}`);
  return save(ctx, claim, { status: 'submitted', submittedAt: ctx.now() }, 'submitted', actor);
}

async function decide(ctx, outcome) {
  const actor = ctx.actor();
  const claim = await load(ctx);
  const isManager = ctx.deps.directory.reportsOf(actor.id).length > 0;
  if (!hasRole(actor, 'hr') && !isManager) throw forbidden('only managers and hr decide');
  let reason = null;
  if (outcome === 'rejected') {
    const body = await ctx.body();
    const f = fields();
    reason = f.text(body.reason, '/reason');
    f.done();
  }
  return save(ctx, claim, { status: outcome, decidedBy: actor.id, decidedAt: ctx.now(), decisionReason: reason }, outcome, actor);
}

async function cancel(ctx) {
  const actor = ctx.actor();
  const claim = await load(ctx);
  if (!['draft', 'submitted'].includes(claim.status)) throw invalidState(`the claim is ${claim.status}`);
  return save(ctx, claim, { status: 'cancelled' }, 'cancelled', actor);
}

async function pay(ctx) {
  const actor = ctx.actor();
  const claim = await load(ctx);
  if (!hasRole(actor, 'finance')) throw forbidden('only finance marks claims paid');
  return save(ctx, claim, { status: 'paid', paidBy: actor.id, paidAt: ctx.now() }, 'paid', actor);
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
