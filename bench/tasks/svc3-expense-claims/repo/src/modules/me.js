'use strict';

// GET /me: the signed-in employee and their direct reports.
async function show(ctx) {
  const actor = ctx.actor();
  const reports = ctx.deps.directory.reportsOf(actor.id).map((e) => ({ id: e.id, name: e.name }));
  return { status: 200, body: { id: actor.id, name: actor.name, managerId: actor.managerId, roles: actor.roles, reports } };
}

module.exports = { register: (route) => route('GET', '/me', show) };
