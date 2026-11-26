'use strict';
// Shift swaps: an employee offers one of their shifts for a colleague's; the colleague accepts or declines; a manager
// of the team approves (the two assignees are exchanged) or rejects. Built like leave requests (docs/conventions.md).
const { errors, paginate, newestFirst } = require('./http.js');
const v = require('./validate.js');

const STATUSES = ['pending', 'accepted', 'declined', 'approved', 'rejected', 'cancelled'];

function present(swap) {
  const { id, teamId, requesterId, colleagueId, shiftId, withShiftId, note, status, acceptedAt, decidedBy, decidedAt, decisionNote, createdAt } = swap;
  return { id, teamId, requesterId, colleagueId, shiftId, withShiftId, note, status, acceptedAt, decidedBy, decidedAt, decisionNote, createdAt };
}

function shiftSwapRoutes(router, { store, audit, clock }) {
  const nowIso = () => new Date(clock.now()).toISOString();
  const record = (ctx, event, swap) => audit.record({ at: nowIso(), actorId: ctx.user.id, action: `shift_swap.${event}`, targetId: swap.id, teamId: swap.teamId });

  const isParty = (user, swap) => swap.requesterId === user.id || swap.colleagueId === user.id;
  // Visible to the two people swapping and to the managers of their team.
  const visible = (user, swap) => swap.teamId === user.teamId && (user.role === 'manager' || isParty(user, swap));

  async function load(ctx) {
    const swap = await store.get('shiftSwaps', ctx.params.id);
    if (!swap || !visible(ctx.user, swap)) throw errors.notFound('no such shift swap');
    return swap;
  }

  // A shift of the caller's team that has not started yet, or a field error.
  async function teamShift(ctx, id, name, fields) {
    if (id === undefined) return undefined;
    const shift = await store.get('shifts', id);
    if (!shift || shift.teamId !== ctx.user.teamId) { fields[name] = 'is not a shift of your team'; return undefined; }
    if (Date.parse(shift.start) <= clock.now()) { fields[name] = 'has already started'; return undefined; }
    return shift;
  }

  router.add('POST', '/shift-swaps', async (ctx) => {
    const body = await ctx.body();
    const fields = {};
    const shiftId = v.requiredId(body, 'shiftId', fields);
    const withShiftId = v.requiredId(body, 'withShiftId', fields);
    const note = v.optionalText(body, 'note', fields);
    const shift = await teamShift(ctx, shiftId, 'shiftId', fields);
    const withShift = await teamShift(ctx, withShiftId, 'withShiftId', fields);
    if (shift && shift.assigneeId !== ctx.user.id) fields.shiftId = 'must be one of your own shifts';
    if (withShift && withShift.assigneeId === ctx.user.id) fields.withShiftId = "must be a colleague's shift";
    if (Object.keys(fields).length) throw errors.invalid(fields);
    // Only the documented fields come from the body; owner, colleague, team and status are set here.
    const swap = {
      id: v.newId('sw'),
      teamId: ctx.user.teamId,
      requesterId: ctx.user.id,
      colleagueId: withShift.assigneeId,
      shiftId,
      withShiftId,
      note,
      status: 'pending',
      acceptedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: nowIso(),
    };
    await store.insert('shiftSwaps', swap);
    await record(ctx, 'created', swap);
    return [201, present(swap)];
  });

  router.add('GET', '/shift-swaps', async (ctx) => {
    const fields = {};
    const status = v.queryChoice(ctx.query, 'status', STATUSES, fields);
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const all = await store.find('shiftSwaps', { teamId: ctx.user.teamId });
    const mine = all.filter((swap) => visible(ctx.user, swap) && (!status || swap.status === status)).sort(newestFirst);
    const page = paginate(mine, ctx.query);
    return [200, { items: page.items.map(present), nextCursor: page.nextCursor }];
  });

  router.add('GET', '/shift-swaps/:id', async (ctx) => [200, present(await load(ctx))]);

  // A state change guarded by compare-and-set on the status the swap had when it was checked.
  async function transition(ctx, swap, from, changes, event) {
    if (!from.includes(swap.status)) throw errors.conflict(`the shift swap is ${swap.status}`);
    const updated = await store.update('shiftSwaps', swap.id, changes, { expect: { status: swap.status } });
    if (!updated) throw errors.conflict('the shift swap changed in the meantime');
    await record(ctx, event, updated);
    return [200, present(updated)];
  }

  // accept / decline: only the colleague whose shift was asked for.
  router.add('POST', '/shift-swaps/:id/accept', async (ctx) => {
    const swap = await load(ctx);
    if (swap.colleagueId !== ctx.user.id) throw errors.forbidden('only the colleague who was asked can accept');
    return transition(ctx, swap, ['pending'], { status: 'accepted', acceptedAt: nowIso() }, 'accepted');
  });

  router.add('POST', '/shift-swaps/:id/decline', async (ctx) => {
    const swap = await load(ctx);
    if (swap.colleagueId !== ctx.user.id) throw errors.forbidden('only the colleague who was asked can decline');
    return transition(ctx, swap, ['pending'], { status: 'declined', decidedBy: ctx.user.id, decidedAt: nowIso() }, 'declined');
  });

  async function managerDecision(ctx) {
    const swap = await load(ctx);
    if (ctx.user.role !== 'manager') throw errors.forbidden('only managers decide shift swaps');
    if (isParty(ctx.user, swap)) throw errors.forbidden('another manager has to decide a swap you are part of');
    const body = await ctx.optionalBody();
    const fields = {};
    const decisionNote = v.optionalText(body, 'note', fields);
    if (Object.keys(fields).length) throw errors.invalid(fields);
    return { swap, decisionNote };
  }

  // approve: only after the colleague accepted. The two shifts change hands and the swap is approved in one atomic
  // batch, and only if both shifts still belong to the two people and the swap is still accepted.
  router.add('POST', '/shift-swaps/:id/approve', async (ctx) => {
    const { swap, decisionNote } = await managerDecision(ctx);
    if (swap.status !== 'accepted') throw errors.conflict(swap.status === 'pending' ? 'the colleague has not accepted yet' : `the shift swap is ${swap.status}`);
    const at = nowIso();
    const done = await store.batch([
      { collection: 'shiftSwaps', id: swap.id, changes: { status: 'approved', decidedBy: ctx.user.id, decidedAt: at, decisionNote }, expect: { status: 'accepted' } },
      { collection: 'shifts', id: swap.shiftId, changes: { assigneeId: swap.colleagueId }, expect: { assigneeId: swap.requesterId, teamId: swap.teamId } },
      { collection: 'shifts', id: swap.withShiftId, changes: { assigneeId: swap.requesterId }, expect: { assigneeId: swap.colleagueId, teamId: swap.teamId } },
    ]);
    if (!done) throw errors.conflict('the shift swap or one of its shifts changed in the meantime');
    await record(ctx, 'approved', done[0]);
    return [200, present(done[0])];
  });

  router.add('POST', '/shift-swaps/:id/reject', async (ctx) => {
    const { swap, decisionNote } = await managerDecision(ctx);
    return transition(ctx, swap, ['pending', 'accepted'], { status: 'rejected', decidedBy: ctx.user.id, decidedAt: nowIso(), decisionNote }, 'rejected');
  });

  // cancel: only the requester, until it is decided.
  router.add('POST', '/shift-swaps/:id/cancel', async (ctx) => {
    const swap = await load(ctx);
    if (swap.requesterId !== ctx.user.id) throw errors.forbidden('only the requester can cancel a shift swap');
    return transition(ctx, swap, ['pending', 'accepted'], { status: 'cancelled' }, 'cancelled');
  });
}

module.exports = { shiftSwapRoutes };
