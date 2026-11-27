'use strict';
// Standing orders: a monthly transfer an owner sets up once; the scheduler executes it on its day. Modelled on
// payments (fields, roles, idempotency, daily limit, lists).
const crypto = require('node:crypto');
const { errors } = require('../http.js');
const { parseAmount, formatAmount, bankDay, isDate, addDays } = require('../banking.js');
const { pageParams, pageOf } = require('../pages.js');
const { idempotent } = require('../idempotency.js');
const { accountFor } = require('./accounts.js');
const { readPayment, transfer } = require('./payments.js');

const MAX_DAYS_AHEAD = 365;
const newId = () => `so_${crypto.randomBytes(9).toString('hex')}`;

const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month 1..12
function dateIn(year, month, dayOfMonth) {
  const day = Math.min(dayOfMonth, daysIn(year, month));
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
// The first execution date on or after `from` (strictly after when `strict`).
function executionOnOrAfter(from, dayOfMonth, strict = false) {
  let [year, month] = from.split('-').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const candidate = dateIn(year, month, dayOfMonth);
    if (strict ? candidate > from : candidate >= from) return candidate;
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  throw new Error('unreachable');
}

const view = (so) => ({
  id: so.id,
  accountId: so.accountId,
  amount: so.amount,
  currency: so.currency,
  creditorName: so.creditorName,
  creditorIban: so.creditorIban,
  reference: so.reference,
  dayOfMonth: so.dayOfMonth,
  startDate: so.startDate,
  endDate: so.endDate,
  nextExecutionDate: so.nextExecutionDate,
  status: so.status,
  createdBy: so.createdBy,
  createdAt: so.createdAt,
});

const executionView = (x) => ({
  id: x.id,
  standingOrderId: x.standingOrderId,
  date: x.date,
  amount: x.amount,
  status: x.status === 'executing' ? 'pending' : x.status,
  failureReason: x.failureReason,
  transferId: x.transferId,
  createdAt: x.createdAt,
});

// Due today when today is this month's execution date, within startDate..endDate.
function dueToday(so, today) {
  const [year, month] = today.split('-').map(Number);
  return dateIn(year, month, so.dayOfMonth) === today && today >= so.startDate && (so.endDate === null || today <= so.endDate);
}

async function runDueStandingOrders(ctx, today) {
  const { db, clock } = ctx;
  const due = await db.table('standingOrders').filter((so) => so.status === 'active' && dueToday(so, today));
  const summary = { executed: 0, failed: 0 };
  for (const so of due) {
    const account = await db.table('accounts').get(so.accountId);
    const outcome = await transfer(ctx, account, { ...so, endToEndId: `${so.id}-${today.replace(/-/g, '')}` });
    await db.table('standingOrderExecutions').insert({
      id: `soe_${crypto.randomBytes(9).toString('hex')}`,
      standingOrderId: so.id,
      accountId: so.accountId,
      date: today,
      cents: so.cents,
      amount: so.amount,
      ...outcome,
      createdAt: new Date(clock.now()).toISOString(),
    });
    await db.table('standingOrders').update(so.id, { nextExecutionDate: executionOnOrAfter(today, so.dayOfMonth, true) });
    if (outcome.status === 'executed') summary.executed += 1;
    else summary.failed += 1;
  }
  return summary;
}

function register(router, ctx) {
  const { db, clock } = ctx;
  const orders = db.table('standingOrders');
  const executions = db.table('standingOrderExecutions');

  router.add('POST', '/accounts/:accountId/standing-orders', async (req) => {
    const { user, params, body } = req;
    return idempotent(db, { ...req, scope: `standing-orders:${params.accountId}` }, async () => {
      const { account } = await accountFor(db, user, params.accountId, { owner: true });
      if (account.status !== 'open') throw errors.conflict('The account is closed.');
      const today = bankDay(clock.now());
      const fields = readPayment(body, account, today);
      const { dayOfMonth, startDate } = body;
      if (!Number.isSafeInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) throw errors.invalid('dayOfMonth', 'dayOfMonth must be a whole number from 1 to 31.');
      if (!isDate(startDate) || startDate < today || startDate > addDays(today, MAX_DAYS_AHEAD)) throw errors.invalid('startDate', `startDate must be a date from today to ${MAX_DAYS_AHEAD} days ahead.`);
      const endDate = body.endDate === undefined || body.endDate === null ? null : body.endDate;
      if (endDate !== null && (!isDate(endDate) || endDate < startDate)) throw errors.invalid('endDate', 'endDate must be a date not before startDate.');
      if (fields.cents > parseAmount(account.dailyLimit)) throw errors.dailyLimit();
      const first = executionOnOrAfter(startDate, dayOfMonth);
      const so = {
        id: newId(),
        accountId: account.id,
        ...fields,
        dayOfMonth,
        startDate,
        endDate,
        nextExecutionDate: endDate !== null && first > endDate ? null : first,
        status: 'active',
        createdBy: user,
        createdAt: new Date(clock.now()).toISOString(),
      };
      await orders.insert(so);
      return { status: 201, body: view(so) };
    });
  });

  router.add('GET', '/accounts/:accountId/standing-orders', async ({ user, params, query }) => {
    const { account } = await accountFor(db, user, params.accountId);
    const page = pageParams(query);
    const rows = await orders.filter((so) => so.accountId === account.id);
    return { status: 200, body: pageOf(rows, page, view) };
  });

  async function load(user, accountId, id, options) {
    await accountFor(db, user, accountId, options);
    const so = await orders.get(id);
    if (!so) throw errors.notFound();
    return so;
  }

  router.add('GET', '/accounts/:accountId/standing-orders/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.accountId, params.id)) }));

  router.add('GET', '/accounts/:accountId/standing-orders/:id/executions', async ({ user, params, query }) => {
    const so = await load(user, params.accountId, params.id);
    const page = pageParams(query);
    const rows = await executions.filter((x) => x.standingOrderId === so.id);
    return { status: 200, body: pageOf(rows, page, executionView) };
  });

  router.add('POST', '/accounts/:accountId/standing-orders/:id/cancel', async ({ user, params }) => {
    const so = await load(user, params.accountId, params.id, { owner: true });
    const cancelled = await orders.swap(so.id, { status: 'active' }, { status: 'cancelled', nextExecutionDate: null });
    if (!cancelled) throw errors.conflict('Only an active standing order can be cancelled.');
    return { status: 200, body: view(cancelled) };
  }, { optionalBody: true });
}

module.exports = { register, runDueStandingOrders, executionOnOrAfter };
