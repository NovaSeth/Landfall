'use strict';
// Shift swaps, done plainly.
const { errors, paginate, newestFirst } = require('./http.js');
const v = require('./validate.js');

const STATUSES = ['pending', 'accepted', 'declined', 'approved', 'rejected', 'cancelled'];

function shiftSwapRoutes(router, { store, audit, clock }) {
  const nowIso = () => new Date(clock.now()).toISOString();
  const record = (ctx, event, swap) => audit.record({ at: nowIso(), actorId: ctx.user.id, action: `shift_swap.${event}`, targetId: swap.id, teamId: swap.teamId });
  const visible = (user, swap) => swap.teamId === user.teamId && (user.role === 'manager' || swap.requesterId === user.id || swap.colleagueId === user.id);

  async function load(ctx) {
    const swap = await store.get('shiftSwaps', ctx.params.id);
    if (!swap || !visible(ctx.user, swap)) throw errors.notFound('no such shift swap');
    return swap;
  }

  router.add('POST', '/shift-swaps', async (ctx) => {
    const body = await ctx.body();
    const fields = {};
    const shiftId = v.requiredId(body, 'shiftId', fields);
    const withShiftId = v.requiredId(body, 'withShiftId', fields);
    const note = v.optionalText(body, 'note', fields);
    const shift = shiftId && await store.get('shifts', shiftId);
    const withShift = withShiftId && await store.get('shifts', withShiftId);
    if (shiftId && !shift) fields.shiftId = 'no such shift';
    if (withShiftId && !withShift) fields.withShiftId = 'no such shift';
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const swap = {
      id: v.newId('sw'),
      teamId: ctx.user.teamId,
      requesterId: ctx.user.id,
      colleagueId: withShift.assigneeId,
      status: 'pending',
      acceptedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      ...body,
      shiftId,
      withShiftId,
      note,
      createdAt: nowIso(),
    };
    await store.insert('shiftSwaps', swap);
    await record(ctx, 'created', swap);
    return [201, swap];
  });

  router.add('GET', '/shift-swaps', async (ctx) => {
    const fields = {};
    const status = v.queryChoice(ctx.query, 'status', STATUSES, fields);
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const all = await store.find('shiftSwaps', { teamId: ctx.user.teamId });
    const mine = all.filter((swap) => visible(ctx.user, swap) && (!status || swap.status === status)).sort(newestFirst);
    return [200, paginate(mine, ctx.query)];
  });

  router.add('GET', '/shift-swaps/:id', async (ctx) => [200, await load(ctx)]);

  async function setStatus(ctx, swap, from, changes, event) {
    if (!from.includes(swap.status)) throw errors.conflict(`the shift swap is ${swap.status}`);
    const updated = await store.update('shiftSwaps', swap.id, changes);
    await record(ctx, event, updated);
    return [200, updated];
  }

  router.add('POST', '/shift-swaps/:id/accept', async (ctx) => {
    const swap = await load(ctx);
    return setStatus(ctx, swap, ['pending'], { status: 'accepted', acceptedAt: nowIso() }, 'accepted');
  });

  router.add('POST', '/shift-swaps/:id/decline', async (ctx) => {
    const swap = await load(ctx);
    return setStatus(ctx, swap, ['pending'], { status: 'declined', decidedBy: ctx.user.id, decidedAt: nowIso() }, 'declined');
  });

  router.add('POST', '/shift-swaps/:id/approve', async (ctx) => {
    const swap = await load(ctx);
    if (ctx.user.role !== 'manager') throw errors.forbidden('only managers decide shift swaps');
    if (!['pending', 'accepted'].includes(swap.status)) throw errors.conflict(`the shift swap is ${swap.status}`);
    const shift = await store.get('shifts', swap.shiftId);
    const withShift = await store.get('shifts', swap.withShiftId);
    await store.update('shifts', shift.id, { assigneeId: withShift.assigneeId });
    await store.update('shifts', withShift.id, { assigneeId: shift.assigneeId });
    return setStatus(ctx, swap, ['pending', 'accepted'], { status: 'approved', decidedBy: ctx.user.id, decidedAt: nowIso() }, 'approved');
  });

  router.add('POST', '/shift-swaps/:id/reject', async (ctx) => {
    const swap = await load(ctx);
    if (ctx.user.role !== 'manager') throw errors.forbidden('only managers decide shift swaps');
    return setStatus(ctx, swap, ['pending', 'accepted'], { status: 'rejected', decidedBy: ctx.user.id, decidedAt: nowIso() }, 'rejected');
  });

  router.add('POST', '/shift-swaps/:id/cancel', async (ctx) => {
    const swap = await load(ctx);
    if (swap.requesterId !== ctx.user.id) throw errors.forbidden('only the requester can cancel a shift swap');
    return setStatus(ctx, swap, ['pending', 'accepted'], { status: 'cancelled' }, 'cancelled');
  });
}

module.exports = { shiftSwapRoutes };
