'use strict';
const { checker } = require('../lib/validate.js');
const { listQuery, page } = require('../lib/pagination.js');
const { parseAmount, formatAmount } = require('../lib/money.js');
const { idempotent } = require('../lib/idempotency.js');
const { conflict, notFound } = require('../lib/errors.js');
const { newId } = require('../lib/ids.js');

const present = (n) => ({
  id: n.id,
  invoiceId: n.invoiceId,
  amount: formatAmount(n.amount, n.currency),
  currency: n.currency,
  reason: n.reason,
  createdAt: n.createdAt,
  createdBy: n.createdBy,
});

async function create(ctx) {
  const principal = ctx.auth();
  const { store } = ctx.deps;
  const invoice = await store.get('invoices', ctx.params.id);
  if (!invoice) throw notFound('invoice');
  const body = await ctx.body();
  const v = checker(body);
  const amount = parseAmount(body.amount, invoice.currency);
  if (amount === null) v.fail('amount', 'must be an amount');
  const reason = v.text('reason');
  v.done();

  return idempotent(ctx, principal, body, async () => {
    if (amount > invoice.amountDue) throw conflict('amount_exceeds_due', 'the credit is more than is due');
    const note = {
      id: newId('crn'),
      orgId: principal.orgId,
      invoiceId: invoice.id,
      currency: invoice.currency,
      createdAt: ctx.now(),
      createdBy: principal.userId,
      ...body,
      amount,
      reason,
    };
    await store.insert('credit_notes', note);
    const amountDue = invoice.amountDue - amount;
    await store.update('invoices', invoice.id, { amountDue, status: amountDue === 0 ? 'settled' : invoice.status });
    await ctx.deps.audit.record({ at: ctx.now(), orgId: principal.orgId, actorId: principal.userId, action: 'credit_note.created', targetId: note.id });
    return { status: 201, body: present(note) };
  });
}

async function list(ctx) {
  ctx.auth();
  const query = listQuery(ctx.query);
  const invoice = await ctx.deps.store.get('invoices', ctx.params.id);
  if (!invoice) throw notFound('invoice');
  const records = await ctx.deps.store.find('credit_notes', { invoiceId: invoice.id });
  return { status: 200, body: page(records, query, present) };
}

async function show(ctx) {
  ctx.auth();
  const note = await ctx.deps.store.get('credit_notes', ctx.params.id);
  if (!note) throw notFound('credit note');
  return { status: 200, body: present(note) };
}

module.exports = {
  routes: [
    ['POST', '/invoices/:id/credit-notes', create],
    ['GET', '/invoices/:id/credit-notes', list],
    ['GET', '/credit-notes/:id', show],
  ],
};
