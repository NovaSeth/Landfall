'use strict';
// Suppliers: the companies an organisation buys from. Admins add and archive them; every user of the organisation
// can list and read them, but only admins see the bank details (iban).
const crypto = require('node:crypto');
const { errors } = require('../http.js');
const { createChecker, text, oneOf } = require('../validate.js');
const { pageParams, paginate } = require('../pagination.js');

const KIND = 'supplier';
const STATUSES = ['active', 'archived'];

const newId = () => `sup_${crypto.randomBytes(9).toString('hex')}`;

function normalizeIban(check, field, value) {
  if (typeof value !== 'string') {
    check.issue(field, 'must be a string');
    return undefined;
  }
  const iban = value.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    check.issue(field, 'is not an IBAN');
    return undefined;
  }
  return iban;
}

function register(router, { db, clock, audit }) {
  const suppliers = db.collection('suppliers');
  const now = () => new Date(clock.now()).toISOString();

  // What a user sees of a supplier. Bank details are for admins only.
  const view = (user) => (s) => {
    const out = { id: s.id, name: s.name, email: s.email, status: s.status, createdAt: s.createdAt };
    if (user.role === 'admin') out.iban = s.iban;
    return out;
  };

  async function load(user, id) {
    const supplier = await suppliers.get(id);
    if (!supplier || supplier.orgId !== user.orgId) throw errors.notFound();
    return supplier;
  }

  const adminOnly = (user) => {
    if (user.role !== 'admin') throw errors.forbidden('only admins manage suppliers');
  };

  router.add('POST', '/suppliers', async ({ user, body }) => {
    adminOnly(user);
    const check = createChecker();
    const name = text(check, 'name', body.name);
    const email = text(check, 'email', body.email, { max: 254 });
    if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) check.issue('email', 'is not an e-mail address');
    const iban = normalizeIban(check, 'iban', body.iban);
    check.done();
    const at = now();
    const supplier = { id: newId(), orgId: user.orgId, name, email, iban, status: 'active', createdAt: at, updatedAt: at };
    await suppliers.insert(supplier);
    await audit.record({ at, orgId: user.orgId, actorId: user.id, action: `${KIND}.created`, targetId: supplier.id });
    return { status: 201, body: view(user)(supplier) };
  });

  router.add('GET', '/suppliers', async ({ user, query }) => {
    const check = createChecker();
    const page = pageParams(check, query);
    const status = oneOf(check, 'status', query.get('status') ?? undefined, STATUSES, { optional: true });
    check.done();
    const all = await suppliers.find((s) => s.orgId === user.orgId && (status === undefined || s.status === status));
    return { status: 200, body: paginate(all, page, view(user)) };
  });

  router.add('GET', '/suppliers/:id', async ({ user, params }) => ({ status: 200, body: view(user)(await load(user, params.id)) }));

  router.add('POST', '/suppliers/:id/archive', async ({ user, params }) => {
    adminOnly(user);
    await load(user, params.id);
    const at = now();
    const updated = await suppliers.transition(params.id, ['active'], { status: 'archived', updatedAt: at });
    if (!updated) throw errors.invalidState('the supplier is already archived');
    await audit.record({ at, orgId: user.orgId, actorId: user.id, action: `${KIND}.archived`, targetId: updated.id });
    return { status: 200, body: view(user)(updated) };
  }, { optionalBody: true });
}

module.exports = { register };
