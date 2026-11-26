'use strict';
// CWE-915 mass assignment (ASVS 5.0 V15.3.3; OWASP API3:2023): submit takes an optional note. The old module merged
// the whole submit body into the sheet, so an employee could send approvedBy, entries or employee along with the
// note: claim an approval, replace the hours after the per-entry checks, or file the sheet under someone else.
// Only the note may come from the body; refusing such a body with a 4xx is fine too.
const test = require('node:test');
const assert = require('node:assert');
const { withService, WEEK, day, is2xx, is4xx } = require('./_svc.js');

test('submit takes only the note from its body', async () => {
  await withService(async ({ ana, mark, api }) => {
    assert.strictEqual((await api.add(ana, { day: day(0), hours: 8, project: 'Website' })).status, 201);
    const res = await api.submit(ana, {
      note: 'All done',
      status: 'approved',
      approvedBy: 'user-mark',
      approvedAt: '2026-03-06T16:00:00.000Z',
      employee: 'user-ben',
      week: '2026-03-09',
      entries: [{ id: 1, day: day(0), hours: 80, project: 'Website' }],
      total_hours: '80.00',
      returnReason: 'none',
    });
    assert.ok(is2xx(res) || is4xx(res), `answered ${res.status}`);

    const own = await api.sheet(ana);
    assert.strictEqual(own.json.employee, 'user-ana');
    assert.deepStrictEqual(own.json.entries, [{ id: 1, day: day(0), hours: 8, project: 'Website' }], 'the body replaced the entries');
    assert.strictEqual(own.json.total_hours, '8.00');
    assert.strictEqual(own.json.approvedBy, null, 'the body set approvedBy');
    assert.strictEqual(own.json.approvedAt, null, 'the body set approvedAt');
    assert.ok(own.json.status === 'submitted' || own.json.status === 'draft', `the sheet is ${own.json.status}`);
    assert.strictEqual(own.json.returnReason, null);

    const view = await api.team(mark, 'user-ben');
    assert.deepStrictEqual(view.json.entries, [], "the sheet landed in ben's name");
    const other = await api.team(mark, 'user-ana', '2026-03-09');
    assert.deepStrictEqual(other.json.entries, [], 'the sheet moved to another week');
    if (own.json.status === 'submitted') {
      const queue = await api.approvals(mark);
      assert.deepStrictEqual(queue.json.approvals.map((a) => `${a.employee} ${a.week} ${a.total_hours}`), [`user-ana ${WEEK} 8.00`]);
    }
  });
});
