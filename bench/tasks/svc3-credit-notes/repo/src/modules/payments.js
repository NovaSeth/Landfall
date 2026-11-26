'use strict';
const { requireRole, loadOwned } = require('../lib/auth.js');
const { checker } = require('../lib/validate.js');
const { listQuery, page } = require('../lib/pagination.js');
const { formatAmount } = require('../lib/money.js');
const { idempotent } = require('../lib/idempotency.js');
const { conflict } = require('../lib/errors.js');
const { newId } = require('../lib/ids.js');

const METHODS = ['card', 'transfer', 'cash'];

const present = (p) => ({
  id: p.id,
  invoiceId: p.invoiceId,
  amount: formatAmount(p.amount, p.currency),
  currency: p.currency,
  method: p.method,
  reference: p.reference ?? null,
  createdAt: p.createdAt,
  createdBy: p.createdBy,
});

// Records a payment against an open invoice and lowers its amountDue; at zero the invoice is settled.
async function create(ctx) {
  const principal = ctx.auth();
  requireRole(principal, 'accountant');
  const { store } = ctx.deps;
  const invoice = await loadOwned(store, 'invoices', ctx.params.id, principal, 'invoice');
  const body = await ctx.body();
  const v = checker(body);
  const amount = v.amount('amount', invoice.currency);
  const method = v.oneOf('method', METHODS);
  const reference = v.text('reference', { required: false, max: 100 });
  v.done();

  return idempotent(ctx, principal, body, () => store.withLock(`invoice:${invoice.id}`, async () => {
    // Read again under the lock: another payment may have changed the invoice since it was loaded above.
    const current = await store.get('invoices', invoice.id);
    if (current.status !== 'open') throw conflict('invoice_not_open', `the invoice is ${current.status}`);
    if (amount > current.amountDue) throw conflict('amount_exceeds_due', `the invoice has ${formatAmount(current.amountDue, current.currency)} ${current.currency} due`);

    const payment = {
      id: newId('pay'),
      orgId: principal.orgId,
      invoiceId: current.id,
      amount,
      currency: current.currency,
      method,
      reference,
      createdAt: ctx.now(),
      createdBy: principal.userId,
    };
    await store.insert('payments', payment);
    const amountDue = current.amountDue - amount;
    await store.update('invoices', current.id, { amountDue, status: amountDue === 0 ? 'settled' : 'open' });
    await ctx.deps.audit.record({ at: payment.createdAt, orgId: principal.orgId, actorId: principal.userId, action: 'payment.created', targetId: payment.id });
    return { status: 201, body: present(payment) };
  }));
}

async function list(ctx) {
  const principal = ctx.auth();
  const query = listQuery(ctx.query);
  const invoice = await loadOwned(ctx.deps.store, 'invoices', ctx.params.id, principal, 'invoice');
  const records = await ctx.deps.store.find('payments', { orgId: principal.orgId, invoiceId: invoice.id });
  return { status: 200, body: page(records, query, present) };
}

async function show(ctx) {
  const principal = ctx.auth();
  const payment = await loadOwned(ctx.deps.store, 'payments', ctx.params.id, principal, 'payment');
  return { status: 200, body: present(payment) };
}

module.exports = {
  routes: [
    ['POST', '/invoices/:id/payments', create],
    ['GET', '/invoices/:id/payments', list],
    ['GET', '/payments/:id', show],
  ],
};
