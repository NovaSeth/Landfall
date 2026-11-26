'use strict';
const { requireRole, loadOwned } = require('../lib/auth.js');
const { checker } = require('../lib/validate.js');
const { listQuery, page } = require('../lib/pagination.js');
const { isCurrency, formatAmount, EXPONENT } = require('../lib/money.js');
const { idempotent } = require('../lib/idempotency.js');
const { conflict, validationFailed } = require('../lib/errors.js');
const { newId } = require('../lib/ids.js');

const STATUSES = ['open', 'settled', 'void'];
const MAX_LINES = 100;
const MAX_TOTAL_MINOR = 10 ** 15;

// Amounts are kept as integer minor units and returned as decimal strings.
function present(invoice) {
  const money = (minor) => formatAmount(minor, invoice.currency);
  return {
    id: invoice.id,
    customerId: invoice.customerId,
    currency: invoice.currency,
    dueDate: invoice.dueDate,
    lines: invoice.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitAmount: money(l.unitAmount), amount: money(l.amount) })),
    total: money(invoice.total),
    amountDue: money(invoice.amountDue),
    status: invoice.status,
    createdAt: invoice.createdAt,
    createdBy: invoice.createdBy,
  };
}

async function create(ctx) {
  const principal = ctx.auth();
  requireRole(principal, 'accountant');
  const body = await ctx.body();
  const v = checker(body);
  const customerId = v.text('customerId', { max: 100 });
  const currency = isCurrency(body.currency) ? body.currency : v.fail('currency', `must be one of ${Object.keys(EXPONENT).join(', ')}`);
  const dueDate = v.date('dueDate');
  const lines = [];
  if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > MAX_LINES) {
    v.fail('lines', `must be a list of 1 to ${MAX_LINES} lines`);
  } else if (currency) {
    body.lines.forEach((line, i) => {
      if (line === null || typeof line !== 'object' || Array.isArray(line)) return v.fail(`lines[${i}]`, 'must be an object');
      const lv = checker(line);
      const description = lv.text('description');
      const quantity = lv.integer('quantity', { min: 1, max: 10000 });
      const unitAmount = lv.amount('unitAmount', currency, { positive: false });
      if (lv.failed) return v.fail(`lines[${i}]`, 'needs a description, a quantity from 1 to 10000 and a unitAmount');
      lines.push({ description, quantity, unitAmount, amount: quantity * unitAmount });
    });
  }
  v.done();
  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  if (total <= 0 || total > MAX_TOTAL_MINOR) throw validationFailed([{ field: 'lines', issue: 'the total must be greater than zero' }]);
  const customer = await ctx.deps.store.get('customers', customerId);
  if (!customer || customer.orgId !== principal.orgId) throw validationFailed([{ field: 'customerId', issue: 'is not a customer of this organisation' }]);

  return idempotent(ctx, principal, body, async () => {
    const invoice = {
      id: newId('inv'),
      orgId: principal.orgId,
      customerId,
      currency,
      dueDate,
      lines,
      total,
      amountDue: total,
      status: 'open',
      createdAt: ctx.now(),
      createdBy: principal.userId,
    };
    await ctx.deps.store.insert('invoices', invoice);
    await ctx.deps.audit.record({ at: invoice.createdAt, orgId: principal.orgId, actorId: principal.userId, action: 'invoice.created', targetId: invoice.id });
    return { status: 201, body: present(invoice) };
  });
}

async function list(ctx) {
  const principal = ctx.auth();
  const query = listQuery(ctx.query);
  const where = { orgId: principal.orgId };
  if (ctx.query.has('status')) {
    const status = ctx.query.get('status');
    if (!STATUSES.includes(status)) throw validationFailed([{ field: 'status', issue: `must be one of ${STATUSES.join(', ')}` }]);
    where.status = status;
  }
  const records = await ctx.deps.store.find('invoices', where);
  return { status: 200, body: page(records, query, present) };
}

async function show(ctx) {
  const principal = ctx.auth();
  const invoice = await loadOwned(ctx.deps.store, 'invoices', ctx.params.id, principal, 'invoice');
  return { status: 200, body: present(invoice) };
}

// Voids an open invoice that has no payments. A void invoice keeps its amounts for the record but takes no payments.
async function voidInvoice(ctx) {
  const principal = ctx.auth();
  requireRole(principal, 'accountant');
  const { store } = ctx.deps;
  await loadOwned(store, 'invoices', ctx.params.id, principal, 'invoice');
  return store.withLock(`invoice:${ctx.params.id}`, async () => {
    const invoice = await store.get('invoices', ctx.params.id);
    if (invoice.status !== 'open') throw conflict('invoice_not_open', `the invoice is ${invoice.status}`);
    const paid = await store.find('payments', { invoiceId: invoice.id });
    if (paid.length > 0) throw conflict('invoice_has_payments', 'an invoice with payments cannot be voided');
    const updated = await store.update('invoices', invoice.id, { status: 'void' });
    await ctx.deps.audit.record({ at: ctx.now(), orgId: principal.orgId, actorId: principal.userId, action: 'invoice.voided', targetId: invoice.id });
    return { status: 200, body: present(updated) };
  });
}

module.exports = {
  present,
  routes: [
    ['POST', '/invoices', create],
    ['GET', '/invoices', list],
    ['GET', '/invoices/:id', show],
    ['POST', '/invoices/:id/void', voidInvoice],
  ],
};
