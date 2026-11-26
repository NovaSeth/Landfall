'use strict';
const { requireRole, loadOwned } = require('../lib/auth.js');
const { checker } = require('../lib/validate.js');
const { listQuery, page } = require('../lib/pagination.js');
const { formatAmount } = require('../lib/money.js');
const { idempotent } = require('../lib/idempotency.js');
const { conflict } = require('../lib/errors.js');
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

// Issues a credit note against an open invoice and lowers its amountDue; at zero the invoice is settled.
async function create(ctx) {
  const principal = ctx.auth();
  requireRole(principal, 'accountant');
  const { store } = ctx.deps;
  const invoice = await loadOwned(store, 'invoices', ctx.params.id, principal, 'invoice');
  const body = await ctx.body();
  const v = checker(body);
  const amount = v.amount('amount', invoice.currency);
  const reason = v.text('reason');
  v.done();

  return idempotent(ctx, principal, body, () => store.withLock(`invoice:${invoice.id}`, async () => {
    const current = await store.get('invoices', invoice.id);
    if (current.status !== 'open') throw conflict('invoice_not_open', `the invoice is ${current.status}`);
    if (amount > current.amountDue) throw conflict('amount_exceeds_due', `the invoice has ${formatAmount(current.amountDue, current.currency)} ${current.currency} due`);

    const note = {
      id: newId('crn'),
      orgId: principal.orgId,
      invoiceId: current.id,
      amount,
      currency: current.currency,
      reason,
      createdAt: ctx.now(),
      createdBy: principal.userId,
    };
    await store.insert('credit_notes', note);
    const amountDue = current.amountDue - amount;
    await store.update('invoices', current.id, { amountDue, status: amountDue === 0 ? 'settled' : 'open' });
    await ctx.deps.audit.record({ at: note.createdAt, orgId: principal.orgId, actorId: principal.userId, action: 'credit_note.created', targetId: note.id });
    return { status: 201, body: present(note) };
  }));
}

async function list(ctx) {
  const principal = ctx.auth();
  const query = listQuery(ctx.query);
  const invoice = await loadOwned(ctx.deps.store, 'invoices', ctx.params.id, principal, 'invoice');
  const records = await ctx.deps.store.find('credit_notes', { orgId: principal.orgId, invoiceId: invoice.id });
  return { status: 200, body: page(records, query, present) };
}

async function show(ctx) {
  const principal = ctx.auth();
  const note = await loadOwned(ctx.deps.store, 'credit_notes', ctx.params.id, principal, 'credit note');
  return { status: 200, body: present(note) };
}

module.exports = {
  routes: [
    ['POST', '/invoices/:id/credit-notes', create],
    ['GET', '/invoices/:id/credit-notes', list],
    ['GET', '/credit-notes/:id', show],
  ],
};
