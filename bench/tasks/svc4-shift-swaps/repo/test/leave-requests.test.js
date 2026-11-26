'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

test('a leave request goes from pending to approved', async () => {
  await withApp(async ({ call, deps }) => {
    const created = await call('POST', '/leave-requests', 'tok-anna', { startDate: '2026-12-21', endDate: '2026-12-24', reason: ' family ', status: 'approved' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.status, 'pending');
    assert.strictEqual(created.json.reason, 'family');
    const approved = await call('POST', `/leave-requests/${created.json.id}/approve`, 'tok-max');
    assert.strictEqual(approved.status, 200);
    assert.strictEqual(approved.json.decidedBy, 'u_max');
    assert.strictEqual((await call('POST', `/leave-requests/${created.json.id}/cancel`, 'tok-anna')).status, 409);
    const actions = (await deps.audit.entries()).map((e) => e.action);
    assert.deepStrictEqual(actions, ['leave_request.created', 'leave_request.approved']);
  });
});

test('others cannot see a leave request', async () => {
  await withApp(async ({ call }) => {
    const created = await call('POST', '/leave-requests', 'tok-anna', { startDate: '2026-12-21', endDate: '2026-12-21' });
    assert.strictEqual((await call('GET', `/leave-requests/${created.json.id}`, 'tok-ben')).status, 404);
    assert.strictEqual((await call('GET', `/leave-requests/${created.json.id}`, 'tok-omar')).status, 404);
    assert.strictEqual((await call('POST', `/leave-requests/${created.json.id}/approve`, 'tok-anna')).status, 403);
    assert.deepStrictEqual((await call('GET', '/leave-requests', 'tok-ben')).json, { items: [], nextCursor: null });
  });
});

test('invalid fields are reported together', async () => {
  await withApp(async ({ call }) => {
    const res = await call('POST', '/leave-requests', 'tok-anna', { startDate: '2026-02-30', reason: 7 });
    assert.strictEqual(res.status, 422);
    assert.deepStrictEqual(Object.keys(res.json.error.fields).sort(), ['endDate', 'reason', 'startDate']);
    assert.strictEqual((await call('GET', '/leave-requests?limit=0', 'tok-anna')).status, 422);
  });
});

test('managers plan shifts', async () => {
  await withApp(async ({ call }) => {
    const shift = await call('POST', '/shifts', 'tok-max', { assigneeId: 'u_anna', start: '2026-11-05T08:00:00+01:00', end: '2026-11-05T16:00:00+01:00' });
    assert.strictEqual(shift.status, 201);
    assert.strictEqual(shift.json.start, '2026-11-05T07:00:00.000Z');
    assert.strictEqual((await call('POST', '/shifts', 'tok-anna', { assigneeId: 'u_anna', start: '2026-11-05T08:00:00Z', end: '2026-11-05T09:00:00Z' })).status, 403);
    assert.strictEqual((await call('POST', `/shifts/${shift.json.id}/reassign`, 'tok-max', { assigneeId: 'u_omar' })).status, 422);
    assert.strictEqual((await call('GET', `/shifts/${shift.json.id}`, 'tok-omar')).status, 404);
  });
});
