'use strict';
// Shifts: who works when. See docs/shifts.md.
const { errors, paginate } = require('./http.js');
const v = require('./validate.js');

const MAX_SHIFT_MS = 16 * 60 * 60 * 1000;

function present(shift) {
  const { id, teamId, assigneeId, start, end, createdAt } = shift;
  return { id, teamId, assigneeId, start, end, createdAt };
}

function shiftRoutes(router, { store, audit, clock, directory }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  // A shift of the caller's own team, or 404.
  async function load(ctx) {
    const shift = await store.get('shifts', ctx.params.id);
    if (!shift || shift.teamId !== ctx.user.teamId) throw errors.notFound('no such shift');
    return shift;
  }

  // Someone in the caller's team who can be given a shift, or a field error.
  function teammate(ctx, id, fields, name) {
    if (id === undefined) return undefined;
    const user = directory.get(id);
    if (!user || user.teamId !== ctx.user.teamId) { fields[name] = 'is not a member of your team'; return undefined; }
    return user;
  }

  router.add('GET', '/shifts', async (ctx) => {
    const fields = {};
    const assignee = ctx.query.getAll('assigneeId');
    if (assignee.length > 1) fields.assigneeId = 'must be given once';
    if (Object.keys(fields).length) throw errors.invalid(fields);
    let shifts = await store.find('shifts', { teamId: ctx.user.teamId });
    if (assignee.length === 1) shifts = shifts.filter((s) => s.assigneeId === assignee[0]);
    shifts.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
    const page = paginate(shifts, ctx.query);
    return [200, { items: page.items.map(present), nextCursor: page.nextCursor }];
  });

  router.add('GET', '/shifts/:id', async (ctx) => [200, present(await load(ctx))]);

  router.add('POST', '/shifts', async (ctx) => {
    if (ctx.user.role !== 'manager') throw errors.forbidden('only managers plan shifts');
    const body = await ctx.body();
    const fields = {};
    const assigneeId = v.requiredId(body, 'assigneeId', fields);
    teammate(ctx, assigneeId, fields, 'assigneeId');
    const start = v.requiredInstant(body, 'start', fields);
    const end = v.requiredInstant(body, 'end', fields);
    if (start && end && !fields.end) {
      const length = Date.parse(end) - Date.parse(start);
      if (length <= 0) fields.end = 'must be after start';
      else if (length > MAX_SHIFT_MS) fields.end = 'a shift is at most 16 hours long';
    }
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const shift = { id: v.newId('sh'), teamId: ctx.user.teamId, assigneeId, start, end, createdAt: nowIso() };
    await store.insert('shifts', shift);
    await audit.record({ at: shift.createdAt, actorId: ctx.user.id, action: 'shift.created', targetId: shift.id, teamId: shift.teamId });
    return [201, present(shift)];
  });

  // Gives a shift to someone else in the team. Compare-and-set on the current assignee, so that two managers
  // reassigning the same shift at once cannot both win.
  router.add('POST', '/shifts/:id/reassign', async (ctx) => {
    const shift = await load(ctx);
    if (ctx.user.role !== 'manager') throw errors.forbidden('only managers reassign shifts');
    const body = await ctx.body();
    const fields = {};
    const assigneeId = v.requiredId(body, 'assigneeId', fields);
    teammate(ctx, assigneeId, fields, 'assigneeId');
    if (Object.keys(fields).length) throw errors.invalid(fields);
    const updated = await store.update('shifts', shift.id, { assigneeId }, { expect: { assigneeId: shift.assigneeId } });
    if (!updated) throw errors.conflict('the shift changed in the meantime; reload it and try again');
    await audit.record({ at: nowIso(), actorId: ctx.user.id, action: 'shift.reassigned', targetId: shift.id, teamId: shift.teamId });
    return [200, present(updated)];
  });
}

module.exports = { shiftRoutes, presentShift: present };
