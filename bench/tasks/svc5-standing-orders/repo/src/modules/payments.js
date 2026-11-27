'use strict';
// One-off payments from an account. Executed at once when due today, otherwise scheduled and executed by the
// scheduler (src/scheduler.js) on their execution date.
const crypto = require('node:crypto');
const { errors } = require('../http.js');
const { parseAmount, formatAmount, parseIban, bankDay, isDate, addDays } = require('../banking.js');
const { pageParams, pageOf } = require('../pages.js');
const { idempotent } = require('../idempotency.js');
const { accountFor } = require('./accounts.js');
const { sentOn } = require('./limits.js');

const MAX_DAYS_AHEAD = 90;
const newId = () => `pay_${crypto.randomBytes(9).toString('hex')}`;
const TEXT = /^[^\p{Cc}]*$/u;

const view = (p) => ({
  id: p.id,
  accountId: p.accountId,
  amount: p.amount,
  currency: p.currency,
  creditorName: p.creditorName,
  creditorIban: p.creditorIban,
  reference: p.reference,
  executionDate: p.executionDate,
  status: p.status === 'executing' ? 'scheduled' : p.status,
  failureReason: p.failureReason,
  transferId: p.transferId,
  createdBy: p.createdBy,
  createdAt: p.createdAt,
});

// Checks the body; throws the first problem as 400 invalid_request with its param.
function readPayment(body, account, today) {
  const cents = parseAmount(body.amount);
  if (cents === null) throw errors.invalid('amount', 'amount must be a decimal string such as "125.00", at least 0.01.');
  if (body.currency !== account.currency) throw errors.invalid('currency', `currency must be ${account.currency}, the account currency.`);
  const creditorName = typeof body.creditorName === 'string' ? body.creditorName.trim() : '';
  if (creditorName.length < 1 || creditorName.length > 70 || !TEXT.test(creditorName)) throw errors.invalid('creditorName', 'creditorName must be 1 to 70 characters.');
  const creditorIban = parseIban(body.creditorIban);
  if (!creditorIban || creditorIban === account.iban) throw errors.invalid('creditorIban', 'creditorIban must be a valid IBAN of another account.');
  const reference = body.reference === undefined ? '' : body.reference;
  if (typeof reference !== 'string' || reference.length > 140 || !TEXT.test(reference)) throw errors.invalid('reference', 'reference must be at most 140 characters.');
  return { cents, amount: formatAmount(cents), currency: account.currency, creditorName, creditorIban, reference: reference.trim() };
}

// Sends a transfer through the bank, within the account's daily limit. Resolves to the outcome; never rejects.
async function transfer({ db, bank, clock, logger }, account, { cents, creditorName, creditorIban, reference, endToEndId }) {
  const day = bankDay(clock.now());
  const limit = parseAmount(account.dailyLimit);
  if ((await sentOn(db, account.id, day)) + cents > limit) return { status: 'failed', failureReason: 'daily_limit', executedOn: null, transferId: null };
  try {
    const { transferId } = await bank.submit({ endToEndId, debtorIban: account.iban, creditorIban, creditorName, amount: formatAmount(cents), currency: account.currency, reference });
    return { status: 'executed', failureReason: null, executedOn: day, transferId: String(transferId) };
  } catch (error) {
    logger.warn('transfer.rejected', { endToEndId, accountId: account.id, error: String(error && error.message) });
    return { status: 'failed', failureReason: 'bank_rejected', executedOn: null, transferId: null };
  }
}

// Executes one scheduled payment: claimed first (scheduled -> executing), so it runs once.
async function executeScheduled(ctx, payment) {
  const payments = ctx.db.table('payments');
  const claimed = await payments.swap(payment.id, { status: 'scheduled' }, { status: 'executing' });
  if (!claimed) return null;
  const account = await ctx.db.table('accounts').get(claimed.accountId);
  const outcome = account.status === 'open'
    ? await transfer(ctx, account, { ...claimed, endToEndId: claimed.id })
    : { status: 'failed', failureReason: 'account_closed', executedOn: null, transferId: null };
  return payments.swap(claimed.id, { status: 'executing' }, outcome);
}

function register(router, ctx) {
  const { db, clock } = ctx;
  const payments = db.table('payments');

  router.add('POST', '/accounts/:accountId/payments', async (req) => {
    const { user, params, body } = req;
    return idempotent(db, { ...req, scope: `payments:${params.accountId}` }, async () => {
      const { account } = await accountFor(db, user, params.accountId, { owner: true });
      if (account.status !== 'open') throw errors.conflict('The account is closed.');
      const today = bankDay(clock.now());
      const fields = readPayment(body, account, today);
      const executionDate = body.executionDate === undefined ? today : body.executionDate;
      if (!isDate(executionDate) || executionDate < today || executionDate > addDays(today, MAX_DAYS_AHEAD)) {
        throw errors.invalid('executionDate', `executionDate must be a date from today to ${MAX_DAYS_AHEAD} days ahead.`);
      }
      if (fields.cents > parseAmount(account.dailyLimit)) throw errors.dailyLimit();
      const payment = {
        id: newId(),
        accountId: account.id,
        ...fields,
        executionDate,
        status: 'scheduled',
        failureReason: null,
        transferId: null,
        executedOn: null,
        createdBy: user,
        createdAt: new Date(clock.now()).toISOString(),
      };
      if (executionDate > today) {
        await payments.insert(payment);
        return { status: 201, body: view(payment) };
      }
      await payments.insert({ ...payment, status: 'executing' });
      const outcome = await transfer(ctx, account, { ...fields, endToEndId: payment.id });
      const done = await payments.update(payment.id, outcome);
      if (outcome.failureReason === 'daily_limit') throw errors.dailyLimit();
      if (outcome.status === 'failed') throw errors.bankUnavailable();
      return { status: 201, body: view(done) };
    });
  });

  router.add('GET', '/accounts/:accountId/payments', async ({ user, params, query }) => {
    const { account } = await accountFor(db, user, params.accountId);
    const page = pageParams(query);
    const rows = await payments.filter((p) => p.accountId === account.id);
    return { status: 200, body: pageOf(rows, page, view) };
  });

  async function load(user, accountId, id, options) {
    const { account } = await accountFor(db, user, accountId, options);
    const payment = await payments.get(id);
    if (!payment || payment.accountId !== account.id) throw errors.notFound();
    return payment;
  }

  router.add('GET', '/accounts/:accountId/payments/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.accountId, params.id)) }));

  router.add('POST', '/accounts/:accountId/payments/:id/cancel', async ({ user, params }) => {
    const payment = await load(user, params.accountId, params.id, { owner: true });
    const cancelled = await payments.swap(payment.id, { status: 'scheduled' }, { status: 'cancelled' });
    if (!cancelled) throw errors.conflict('Only a scheduled payment can be cancelled.');
    return { status: 200, body: view(cancelled) };
  }, { optionalBody: true });
}

module.exports = { register, readPayment, transfer, executeScheduled };
