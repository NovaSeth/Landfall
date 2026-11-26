'use strict';
// Functional (docs/spec.md, GET /approvals): the submitted sheets a person may approve, ordered by week, then by
// employee, each with total_hours as text and submittedAt; draft, returned and approved sheets are not listed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, WEEK, NEXT } = require('./_svc.js');

test('each approver sees their own queue', async () => {
  await withService(async ({ ana, ben, cara, mark, nina, olga, boss, api, clock }) => {
    await api.fileWeek(ben, [[0, 7.5]], WEEK);
    clock.ms = NOW + 60000;
    await api.fileWeek(ana, [[0, 8], [1, 0.25]], NEXT);
    await api.fileWeek(ana, [[0, 8]], WEEK);
    await api.fileWeek(cara, [[2, 6]], WEEK);
    assert.strictEqual((await api.add(ben, { day: '2026-03-10', hours: 1, project: 'Draft' }, NEXT)).status, 201);

    const at0 = new Date(NOW).toISOString();
    const at1 = new Date(NOW + 60000).toISOString();
    const markQueue = await api.approvals(mark);
    assert.strictEqual(markQueue.status, 200, markQueue.text);
    assert.deepStrictEqual(markQueue.json, { approvals: [
      { employee: 'user-ana', week: WEEK, total_hours: '8.00', submittedAt: at1 },
      { employee: 'user-ben', week: WEEK, total_hours: '7.50', submittedAt: at0 },
      { employee: 'user-ana', week: NEXT, total_hours: '8.25', submittedAt: at1 },
    ] });
    assert.deepStrictEqual((await api.approvals(nina)).json.approvals.map((a) => a.employee), ['user-cara']);
    assert.deepStrictEqual((await api.approvals(ana)).json, { approvals: [] });
    assert.deepStrictEqual((await api.approvals(boss)).json, { approvals: [] });
    assert.deepStrictEqual((await api.approvals(olga)).json.approvals.map((a) => `${a.week} ${a.employee}`), [
      `${WEEK} user-ana`, `${WEEK} user-ben`, `${WEEK} user-cara`, `${NEXT} user-ana`,
    ]);

    assert.strictEqual((await api.approve(mark, 'user-ben')).status, 200);
    assert.strictEqual((await api.giveBack(mark, 'user-ana', 'Check Tuesday', NEXT)).status, 200);
    assert.deepStrictEqual((await api.approvals(mark)).json.approvals.map((a) => `${a.week} ${a.employee}`), [`${WEEK} user-ana`]);
  });
});
