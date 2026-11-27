'use strict';
// Purchase orders: like requisitions (same lifecycle, roles, visibility and audit trail), but addressed to one of the
// organisation's suppliers and made of lines whose total the service computes.
const crypto = require('node:crypto');
const { errors } = require('../http.js');
const { createChecker, text, dateOnly, money, oneOf, today } = require('../validate.js');
const { pageParams, paginate } = require('../pagination.js');

const KIND = 'purchase_order';
const STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled'];
const DECIDERS = ['approver', 'admin'];
const MAX_LINES = 200;
const MAX_QUANTITY = 1_000_000;

const newId = () => `po_${crypto.randomBytes(9).toString('hex')}`;

function register(router, { db, clock, audit }) {
  const orders = db.collection('purchaseOrders');
  const suppliers = db.collection('suppliers');
  const orgs = db.collection('orgs');
  const now = () => new Date(clock.now()).toISOString();

  // Only what a purchase order says; the supplier's bank details stay in the suppliers module (admins only).
  const view = (po) => ({
    id: po.id,
    title: po.title,
    supplierId: po.supplierId,
    supplierName: po.supplierName,
    lines: po.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: { ...l.unitPrice }, amount: { ...l.amount } })),
    total: { ...po.total },
    neededBy: po.neededBy,
    notes: po.notes,
    status: po.status,
    requestedBy: po.requestedBy,
    createdAt: po.createdAt,
    updatedAt: po.updatedAt,
    submittedAt: po.submittedAt,
    decidedBy: po.decidedBy,
    decidedAt: po.decidedAt,
    decisionNote: po.decisionNote,
  });

  const visibleTo = (user) => (po) => po.orgId === user.orgId && (user.role !== 'requester' || po.requestedBy === user.id);

  async function load(user, id) {
    const po = await orders.get(id);
    if (!po || !visibleTo(user)(po)) throw errors.notFound();
    return po;
  }

  const record = (user, action, target, at) =>
    audit.record({ at, orgId: user.orgId, actorId: user.id, action: `${KIND}.${action}`, targetId: target.id });

  function readLines(check, value, currency) {
    if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) {
      check.issue('lines', `must be a list of 1 to ${MAX_LINES} lines`);
      return undefined;
    }
    const lines = value.map((line, i) => {
      const field = `lines[${i}]`;
      if (line === null || typeof line !== 'object' || Array.isArray(line)) {
        check.issue(field, 'must be an object { description, quantity, unitPrice }');
        return undefined;
      }
      const description = text(check, `${field}.description`, line.description);
      let quantity = line.quantity;
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
        check.issue(`${field}.quantity`, `must be a whole number from 1 to ${MAX_QUANTITY}`);
        quantity = undefined;
      }
      const unitPrice = money(check, `${field}.unitPrice`, line.unitPrice, currency);
      if (description === undefined || quantity === undefined || unitPrice === undefined) return undefined;
      return { description, quantity, unitPrice, amount: BigInt(quantity) * BigInt(unitPrice.minor) };
    });
    if (lines.some((l) => l === undefined)) return undefined;
    const total = lines.reduce((sum, l) => sum + l.amount, 0n);
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
      check.issue('lines', 'the total is larger than an amount can be');
      return undefined;
    }
    return {
      lines: lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount: { currency, minor: Number(l.amount) } })),
      total: { currency, minor: Number(total) },
    };
  }

  // The client-settable fields, for create (all required except notes) or edit (only those given).
  async function readFields(user, body, { partial }) {
    const org = await orgs.get(user.orgId);
    const check = createChecker();
    const fields = {};
    if (!partial || body.title !== undefined) fields.title = text(check, 'title', body.title);
    if (!partial || body.neededBy !== undefined) fields.neededBy = dateOnly(check, 'neededBy', body.neededBy, { notBefore: today(clock) });
    if (body.notes !== undefined) fields.notes = text(check, 'notes', body.notes, { min: 0, max: 2000 });
    if (!partial || body.supplierId !== undefined) {
      const supplier = typeof body.supplierId === 'string' ? await suppliers.get(body.supplierId) : null;
      if (!supplier || supplier.orgId !== user.orgId || supplier.status !== 'active') {
        check.issue('supplierId', 'must be an active supplier of your organisation');
      } else {
        fields.supplierId = supplier.id;
        fields.supplierName = supplier.name;
      }
    }
    if (!partial || body.lines !== undefined) {
      const parsed = readLines(check, body.lines, org.currency);
      if (parsed) Object.assign(fields, parsed);
    }
    check.done();
    return fields;
  }

  const ownerOnly = (user, po) => {
    if (po.requestedBy !== user.id) throw errors.forbidden('only the requester may do this');
  };

  router.add('POST', '/purchase-orders', async ({ user, body }) => {
    const fields = await readFields(user, body, { partial: false });
    const at = now();
    const po = {
      id: newId(),
      orgId: user.orgId,
      title: fields.title,
      supplierId: fields.supplierId,
      supplierName: fields.supplierName,
      lines: fields.lines,
      total: fields.total,
      neededBy: fields.neededBy,
      notes: fields.notes ?? '',
      status: 'draft',
      requestedBy: user.id,
      createdAt: at,
      updatedAt: at,
      submittedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
    };
    await orders.insert(po);
    await record(user, 'created', po, at);
    return { status: 201, body: view(po) };
  });

  router.add('GET', '/purchase-orders', async ({ user, query }) => {
    const check = createChecker();
    const page = pageParams(check, query);
    const status = oneOf(check, 'status', query.get('status') ?? undefined, STATUSES, { optional: true });
    check.done();
    const visible = visibleTo(user);
    const all = await orders.find((po) => visible(po) && (status === undefined || po.status === status));
    return { status: 200, body: paginate(all, page, view) };
  });

  router.add('GET', '/purchase-orders/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.id)) }));

  router.add('PATCH', '/purchase-orders/:id', async ({ user, params, body }) => {
    const po = await load(user, params.id);
    ownerOnly(user, po);
    if (po.status !== 'draft') throw errors.invalidState('only a draft can be edited');
    const fields = await readFields(user, body, { partial: true });
    const at = now();
    const updated = await orders.transition(po.id, ['draft'], { ...fields, updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft can be edited');
    await record(user, 'updated', updated, at);
    return { status: 200, body: view(updated) };
  });

  router.add('POST', '/purchase-orders/:id/submit', async ({ user, params }) => {
    const po = await load(user, params.id);
    ownerOnly(user, po);
    const at = now();
    const updated = await orders.transition(po.id, ['draft'], { status: 'submitted', submittedAt: at, updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft can be submitted');
    await record(user, 'submitted', updated, at);
    return { status: 200, body: view(updated) };
  }, { optionalBody: true });

  for (const [verb, status, noteRequired] of [['approve', 'approved', false], ['reject', 'rejected', true]]) {
    router.add('POST', `/purchase-orders/:id/${verb}`, async ({ user, params, body }) => {
      const po = await load(user, params.id);
      if (!DECIDERS.includes(user.role)) throw errors.forbidden('only approvers and admins decide purchase orders');
      if (po.requestedBy === user.id) throw errors.forbidden('you cannot decide your own purchase order');
      const check = createChecker();
      const note = text(check, 'note', body.note, { min: noteRequired ? 1 : 0, max: 500, optional: !noteRequired });
      check.done();
      const at = now();
      const updated = await orders.transition(po.id, ['submitted'], { status, decidedBy: user.id, decidedAt: at, decisionNote: note ?? null, updatedAt: at });
      if (!updated) throw errors.invalidState(`only a submitted purchase order can be ${status}`);
      await record(user, status, updated, at);
      return { status: 200, body: view(updated) };
    }, { optionalBody: true });
  }

  router.add('POST', '/purchase-orders/:id/cancel', async ({ user, params }) => {
    const po = await load(user, params.id);
    ownerOnly(user, po);
    const at = now();
    const updated = await orders.transition(po.id, ['draft', 'submitted'], { status: 'cancelled', updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft or submitted purchase order can be cancelled');
    await record(user, 'cancelled', updated, at);
    return { status: 200, body: view(updated) };
  }, { optionalBody: true });
}

module.exports = { register };
