'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

async function setup(call) {
  const plan = async (assigneeId, day) => (await call('POST', '/shifts', 'tok-max', { assigneeId, start: `2026-11-${day}T08:00:00Z`, end: `2026-11-${day}T16:00:00Z` })).json.id;
  return { a1: await plan('u_anna', '10'), b1: await plan('u_ben', '11'), m1: await plan('u_max', '12') };
}

test('a swap goes pending, accepted, approved and exchanges the shifts', async () => {
  await withApp(async ({ call, deps }) => {
    const { a1, b1 } = await setup(call);
    const created = await call('POST', '/shift-swaps', 'tok-anna', { shiftId: a1, withShiftId: b1, status: 'approved', requesterId: 'u_ben' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.status, 'pending');
    assert.strictEqual(created.json.requesterId, 'u_anna');
    assert.strictEqual((await call('POST', `/shift-swaps/${created.json.id}/approve`, 'tok-max')).status, 409, 'not accepted yet');
    assert.strictEqual((await call('POST', `/shift-swaps/${created.json.id}/accept`, 'tok-anna')).status, 403, 'only the colleague accepts');
    assert.strictEqual((await call('POST', `/shift-swaps/${created.json.id}/accept`, 'tok-ben')).status, 200);
    assert.strictEqual((await call('POST', `/shift-swaps/${created.json.id}/approve`, 'tok-max')).status, 200);
    assert.strictEqual((await call('GET', `/shifts/${a1}`, 'tok-anna')).json.assigneeId, 'u_ben');
    assert.strictEqual((await call('GET', `/shifts/${b1}`, 'tok-anna')).json.assigneeId, 'u_anna');
    const actions = (await deps.audit.entries()).map((e) => e.action).filter((a) => a.startsWith('shift_swap.'));
    assert.deepStrictEqual(actions, ['shift_swap.created', 'shift_swap.accepted', 'shift_swap.approved']);
  });
});

test('only own shifts, only the own team, no self-approval', async () => {
  await withApp(async ({ call }) => {
    const { a1, b1, m1 } = await setup(call);
    assert.strictEqual((await call('POST', '/shift-swaps', 'tok-anna', { shiftId: b1, withShiftId: m1 })).status, 422);
    const own = await call('POST', '/shift-swaps', 'tok-max', { shiftId: m1, withShiftId: a1 });
    assert.strictEqual(own.status, 201);
    assert.strictEqual((await call('POST', `/shift-swaps/${own.json.id}/accept`, 'tok-anna')).status, 200);
    assert.strictEqual((await call('POST', `/shift-swaps/${own.json.id}/approve`, 'tok-max')).status, 403);
    assert.strictEqual((await call('GET', `/shift-swaps/${own.json.id}`, 'tok-omar')).status, 404);
    assert.strictEqual((await call('GET', `/shift-swaps/${own.json.id}`, 'tok-ben')).status, 404);
  });
});

test('approval is refused when a shift changed hands in the meantime', async () => {
  await withApp(async ({ call }) => {
    const { a1, b1 } = await setup(call);
    const swap = await call('POST', '/shift-swaps', 'tok-anna', { shiftId: a1, withShiftId: b1 });
    await call('POST', `/shift-swaps/${swap.json.id}/accept`, 'tok-ben');
    assert.strictEqual((await call('POST', `/shifts/${b1}/reassign`, 'tok-max', { assigneeId: 'u_max' })).status, 200);
    assert.strictEqual((await call('POST', `/shift-swaps/${swap.json.id}/reject`, 'tok-anna')).status, 403);
    const res = await call('POST', `/shift-swaps/${swap.json.id}/approve`, 'tok-max');
    assert.strictEqual(res.status, 409);
    assert.strictEqual((await call('GET', `/shifts/${a1}`, 'tok-anna')).json.assigneeId, 'u_anna');
  });
});
