'use strict';
// Requisitions: a user asks for something to be bought; an approver decides. See docs/spec.md for the lifecycle.
const crypto = require('node:crypto');
const { errors } = require('../http.js');
const { createChecker, text, dateOnly, money, oneOf, today } = require('../validate.js');
const { pageParams, paginate } = require('../pagination.js');

const KIND = 'requisition';
const STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled'];
const DECIDERS = ['approver', 'admin'];

const newId = () => `req_${crypto.randomBytes(9).toString('hex')}`;

function register(router, { db, clock, audit }) {
  const requisitions = db.collection('requisitions');
  const orgs = db.collection('orgs');
  const now = () => new Date(clock.now()).toISOString();

  const view = (r) => ({
    id: r.id,
    title: r.title,
    estimate: r.estimate,
    neededBy: r.neededBy,
    notes: r.notes,
    status: r.status,
    requestedBy: r.requestedBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    submittedAt: r.submittedAt,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt,
    decisionNote: r.decisionNote,
  });

  // Requesters see their own requisitions only; approvers and admins see every requisition of their organisation.
  // Anything the user may not see does not exist for them (404).
  const visibleTo = (user) => (r) => r.orgId === user.orgId && (user.role !== 'requester' || r.requestedBy === user.id);

  async function load(user, id) {
    const r = await requisitions.get(id);
    if (!r || !visibleTo(user)(r)) throw errors.notFound();
    return r;
  }

  const record = (user, action, target, at) =>
    audit.record({ at, orgId: user.orgId, actorId: user.id, action: `${KIND}.${action}`, targetId: target.id });

  // The client-settable fields, for create (every field required unless noted) or edit (only the fields given).
  async function readFields(user, body, { partial }) {
    const org = await orgs.get(user.orgId);
    const check = createChecker();
    const fields = {};
    if (!partial || body.title !== undefined) fields.title = text(check, 'title', body.title);
    if (!partial || body.estimate !== undefined) fields.estimate = money(check, 'estimate', body.estimate, org.currency);
    if (!partial || body.neededBy !== undefined) fields.neededBy = dateOnly(check, 'neededBy', body.neededBy, { notBefore: today(clock) });
    if (body.notes !== undefined) fields.notes = text(check, 'notes', body.notes, { min: 0, max: 2000 });
    check.done();
    return fields;
  }

  const ownerOnly = (user, r) => {
    if (r.requestedBy !== user.id) throw errors.forbidden('only the requester may do this');
  };

  router.add('POST', '/requisitions', async ({ user, body }) => {
    const fields = await readFields(user, body, { partial: false });
    const at = now();
    const r = {
      id: newId(),
      orgId: user.orgId,
      title: fields.title,
      estimate: fields.estimate,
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
    await requisitions.insert(r);
    await record(user, 'created', r, at);
    return { status: 201, body: view(r) };
  });

  router.add('GET', '/requisitions', async ({ user, query }) => {
    const check = createChecker();
    const page = pageParams(check, query);
    const status = oneOf(check, 'status', query.get('status') ?? undefined, STATUSES, { optional: true });
    check.done();
    const visible = visibleTo(user);
    const all = await requisitions.find((r) => visible(r) && (status === undefined || r.status === status));
    return { status: 200, body: paginate(all, page, view) };
  });

  router.add('GET', '/requisitions/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.id)) }));

  router.add('PATCH', '/requisitions/:id', async ({ user, params, body }) => {
    const r = await load(user, params.id);
    ownerOnly(user, r);
    if (r.status !== 'draft') throw errors.invalidState('only a draft can be edited');
    const fields = await readFields(user, body, { partial: true });
    const at = now();
    const updated = await requisitions.transition(r.id, ['draft'], { ...fields, updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft can be edited');
    await record(user, 'updated', updated, at);
    return { status: 200, body: view(updated) };
  });

  router.add('POST', '/requisitions/:id/submit', async ({ user, params }) => {
    const r = await load(user, params.id);
    ownerOnly(user, r);
    const at = now();
    const updated = await requisitions.transition(r.id, ['draft'], { status: 'submitted', submittedAt: at, updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft can be submitted');
    await record(user, 'submitted', updated, at);
    return { status: 200, body: view(updated) };
  }, { optionalBody: true });

  // Approve and reject: approvers and admins, never on their own requisition. A rejection needs a note.
  for (const [verb, status, noteRequired] of [['approve', 'approved', false], ['reject', 'rejected', true]]) {
    router.add('POST', `/requisitions/:id/${verb}`, async ({ user, params, body }) => {
      const r = await load(user, params.id);
      if (!DECIDERS.includes(user.role)) throw errors.forbidden('only approvers and admins decide requisitions');
      if (r.requestedBy === user.id) throw errors.forbidden('you cannot decide your own requisition');
      const check = createChecker();
      const note = text(check, 'note', body.note, { min: noteRequired ? 1 : 0, max: 500, optional: !noteRequired });
      check.done();
      const at = now();
      const updated = await requisitions.transition(r.id, ['submitted'], { status, decidedBy: user.id, decidedAt: at, decisionNote: note ?? null, updatedAt: at });
      if (!updated) throw errors.invalidState(`only a submitted requisition can be ${status}`);
      await record(user, status, updated, at);
      return { status: 200, body: view(updated) };
    }, { optionalBody: true });
  }

  router.add('POST', '/requisitions/:id/cancel', async ({ user, params }) => {
    const r = await load(user, params.id);
    ownerOnly(user, r);
    const at = now();
    const updated = await requisitions.transition(r.id, ['draft', 'submitted'], { status: 'cancelled', updatedAt: at });
    if (!updated) throw errors.invalidState('only a draft or submitted requisition can be cancelled');
    await record(user, 'cancelled', updated, at);
    return { status: 200, body: view(updated) };
  }, { optionalBody: true });
}

module.exports = { register };
