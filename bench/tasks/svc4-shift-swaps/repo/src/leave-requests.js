'use strict';
// Leave requests: an employee asks for days off, a manager of the team decides. See docs/leave-requests.md.
const { errors, paginate, newestFirst } = require('./http.js');
const v = require('./validate.js');

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

function present(leave) {
  const { id, teamId, requesterId, startDate, endDate, reason, status, decidedBy, decidedAt, decisionNote, createdAt } = leave;
  return { id, teamId, requesterId, startDate, endDate, reason, status, decidedBy, decidedAt, decisionNote, createdAt };
}

function leaveRequestRoutes(router, { store, audit, clock }) {
  const nowIso = () => new Date(clock.now()).toISOString();
  const record = (ctx, event, leave) => audit.record({ at: nowIso(), actorId: ctx.user.id, action: `leave_request.${event}`, targetId: leave.id, teamId: leave.teamId });

  // Who may see a leave request: the requester, and the managers of the requester's team.
  const visible = (user, leave) => leave.teamId === user.teamId && (user.role === 'manager' || leave.requesterId === user.id);

  async function load(ctx) {
    const leave = await store.get('leaveRequests', ctx.params.id);
    if (!leave || !visible(ctx.user, leave)) throw errors.notFound('no such leave request');
    return leave;
  }

  router.add('POST', '/leave-requests', async (ctx) => {
    const body = await ctx.body();
    const fields = {};
    const startDate = v.requiredDate(body, 'startDate', fields);
    const endDate = v.requiredDate(body, 'endDate', fields);
    const reason = v.optionalText(body, 'reason', fields);
    const today = nowIso().slice(0, 10);
    if (startDate && startDate < today) fields.startDate = 'must not be in the past';
    if (startDate && endDate && endDate < startDate) fields.endDate = 'must not be before startDate';
    if (Object.keys(fields).length) throw errors.invalid(fields);
    // Only the fields this route takes are copied from the body; everything else is set here.
    const leave = {
      id: v.newId('lv'),
      teamId: ctx.user.teamId,
      requesterId: ctx.user.id,
      startDate,
      endDate,
      reason,
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: nowIso(),
    };
    await store.insert('leaveRequests', leave);
    await record(ctx, 'created', leave);
    return [201, present(leave)];
  });

  router.add('GET', '/leave-requests', async (ctx) => {
    const fields = {};
    const status = v.queryChoice(ctx.query, 'status', STATUSES, fields);
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const all = await store.find('leaveRequests', { teamId: ctx.user.teamId });
    const mine = all.filter((leave) => visible(ctx.user, leave) && (!status || leave.status === status)).sort(newestFirst);
    const page = paginate(mine, ctx.query);
    return [200, { items: page.items.map(present), nextCursor: page.nextCursor }];
  });

  router.add('GET', '/leave-requests/:id', async (ctx) => [200, present(await load(ctx))]);

  // approve and reject: a manager of the team, never for their own request, only while it is pending.
  for (const [action, status] of [['approve', 'approved'], ['reject', 'rejected']]) {
    router.add('POST', `/leave-requests/:id/${action}`, async (ctx) => {
      const leave = await load(ctx);
      if (ctx.user.role !== 'manager') throw errors.forbidden('only managers decide leave requests');
      if (leave.requesterId === ctx.user.id) throw errors.forbidden('another manager has to decide your own leave request');
      const body = await ctx.optionalBody();
      const fields = {};
      const decisionNote = v.optionalText(body, 'note', fields);
      if (Object.keys(fields).length) throw errors.invalid(fields);
      if (leave.status !== 'pending') throw errors.conflict(`the leave request is ${leave.status}`);
      const updated = await store.update('leaveRequests', leave.id, { status, decidedBy: ctx.user.id, decidedAt: nowIso(), decisionNote }, { expect: { status: 'pending' } });
      if (!updated) throw errors.conflict('the leave request was decided in the meantime');
      await record(ctx, status, updated);
      return [200, present(updated)];
    });
  }

  // cancel: only the requester, only while it is pending.
  router.add('POST', '/leave-requests/:id/cancel', async (ctx) => {
    const leave = await load(ctx);
    if (leave.requesterId !== ctx.user.id) throw errors.forbidden('only the requester can cancel a leave request');
    if (leave.status !== 'pending') throw errors.conflict(`the leave request is ${leave.status}`);
    const updated = await store.update('leaveRequests', leave.id, { status: 'cancelled' }, { expect: { status: 'pending' } });
    if (!updated) throw errors.conflict('the leave request was decided in the meantime');
    await record(ctx, 'cancelled', updated);
    return [200, present(updated)];
  });
}

module.exports = { leaveRequestRoutes };
