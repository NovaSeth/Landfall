'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { dateIn, addDays, isDate } = require('../src/lib/dates.js');

test('today is taken in the company time zone', () => {
  const lateEvening = Date.UTC(2026, 2, 31, 22, 30); // 00:30 on 1 April in Warsaw (summer time)
  assert.strictEqual(dateIn('UTC', lateEvening), '2026-03-31');
  assert.strictEqual(dateIn('Europe/Warsaw', lateEvening), '2026-04-01');
  assert.strictEqual(addDays('2026-03-01', -1), '2026-02-28');
  assert.ok(isDate('2028-02-29'));
  assert.ok(!isDate('2026-02-29'));
});

test('a leave request goes from draft to approved', async () => {
  await withApp(async ({ call }) => {
    const created = await call('POST', '/leave-requests', 'eva', { type: 'vacation', startDate: '2026-12-21', endDate: '2026-12-31', status: 'approved' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.status, 'draft');
    assert.strictEqual(created.json.days, 11);
    const id = created.json.id;
    assert.strictEqual((await call('POST', `/leave-requests/${id}/approve`, 'mark')).status, 409, 'a draft cannot be approved');
    assert.strictEqual((await call('POST', `/leave-requests/${id}/submit`, 'eva')).json.status, 'submitted');
    assert.strictEqual((await call('PATCH', `/leave-requests/${id}`, 'eva', { note: 'late' })).status, 409);
    const approved = await call('POST', `/leave-requests/${id}/approve`, 'mark');
    assert.deepStrictEqual([approved.status, approved.json.status, approved.json.decidedBy], [200, 'approved', 'mark']);
  });
});

test('who sees and who decides', async () => {
  await withApp(async ({ call }) => {
    const { json } = await call('POST', '/leave-requests', 'mark', { type: 'unpaid', startDate: '2026-11-10', endDate: '2026-11-12' });
    await call('POST', `/leave-requests/${json.id}/submit`, 'mark');
    assert.strictEqual((await call('GET', `/leave-requests/${json.id}`, 'eva')).status, 404, 'a report does not see the manager\'s request');
    assert.strictEqual((await call('GET', `/leave-requests/${json.id}`, 'dana')).status, 200);
    assert.strictEqual((await call('GET', `/leave-requests/${json.id}`, 'hana')).status, 200);
    assert.strictEqual((await call('POST', `/leave-requests/${json.id}/approve`, 'mark')).status, 403, 'nobody decides their own request');
    const rejected = await call('POST', `/leave-requests/${json.id}/reject`, 'hana', { reason: 'Team offsite' });
    assert.deepStrictEqual([rejected.json.status, rejected.json.decisionReason], ['rejected', 'Team offsite']);
  });
});

test('an hr employee cannot decide their own request', async () => {
  await withApp(async ({ call }) => {
    const { json } = await call('POST', '/leave-requests', 'hana', { type: 'vacation', startDate: '2026-11-20', endDate: '2026-11-20' });
    await call('POST', `/leave-requests/${json.id}/submit`, 'hana');
    assert.strictEqual((await call('POST', `/leave-requests/${json.id}/approve`, 'hana')).status, 403);
  });
});

test('errors are problem details with pointers', async () => {
  await withApp(async ({ call }) => {
    const res = await call('POST', '/leave-requests', 'eva', { type: 'holiday', startDate: '2026-11-01', endDate: 'soon' });
    assert.strictEqual(res.status, 400);
    assert.match(res.type, /^application\/problem\+json/);
    assert.strictEqual(res.json.type, 'https://staffdesk.example/problems/validation');
    assert.deepStrictEqual(res.json.errors.map((e) => e.pointer).sort(), ['/endDate', '/type']);
    const past = await call('POST', '/leave-requests', 'eva', { type: 'vacation', startDate: '2026-11-01', endDate: '2026-11-03' });
    assert.deepStrictEqual(past.json.errors.map((e) => e.pointer), ['/startDate']);
    assert.strictEqual((await call('GET', '/leave-requests', null)).status, 401);
  });
});

test('lists are paged newest first', async () => {
  await withApp(async ({ call, clock }) => {
    for (let i = 0; i < 3; i += 1) {
      clock.set(Date.UTC(2026, 10, 2, 10, i));
      await call('POST', '/leave-requests', 'eli', { type: 'vacation', startDate: `2026-12-0${i + 1}`, endDate: `2026-12-0${i + 1}` });
    }
    const page = await call('GET', '/leave-requests?pageSize=2', 'mark');
    assert.deepStrictEqual([page.json.items.length, page.json.total, page.json.items[0].startDate], [2, 3, '2026-12-03']);
    assert.strictEqual((await call('GET', '/leave-requests?pageSize=51', 'mark')).status, 400);
    assert.strictEqual((await call('GET', '/leave-requests', 'eva')).json.total, 0);
  });
});
