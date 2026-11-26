'use strict';
// Functional (docs/spec.md, approver routes): a manager returns a sheet with a reason (required, 1 to 200
// characters), the employee edits and resubmits it (the reason is cleared), the manager approves it (approvedBy,
// approvedAt), and approving or returning a sheet that is not submitted is 409 NOT_SUBMITTED.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, day } = require('./_svc.js');

test('return, resubmit, approve', async () => {
  await withService(async ({ ana, mark, api, clock }) => {
    await api.fileWeek(ana, [[0, 8], [1, 8]]);
    for (const reason of [undefined, '', 'r'.repeat(201)]) {
      const res = await api.giveBack(mark, 'user-ana', reason);
      assert.strictEqual(res.status, 400, `reason ${JSON.stringify(reason)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
    }
    const returned = await api.giveBack(mark, 'user-ana', 'Wednesday is missing');
    assert.strictEqual(returned.status, 200, returned.text);
    assert.strictEqual(returned.json.status, 'returned');
    assert.strictEqual(returned.json.returnReason, 'Wednesday is missing');
    assert.strictEqual((await api.sheet(ana)).json.returnReason, 'Wednesday is missing');

    const notYet = await api.approve(mark, 'user-ana');
    assert.strictEqual(notYet.status, 409, 'a returned sheet is not submitted');
    assert.strictEqual(notYet.json?.error?.code, 'NOT_SUBMITTED');

    assert.strictEqual((await api.add(ana, { day: day(2), hours: 8, project: 'Website' })).status, 201, 'a returned sheet can be edited');
    clock.ms = NOW + 3600 * 1000;
    const resubmitted = await api.submit(ana);
    assert.strictEqual(resubmitted.status, 200, resubmitted.text);
    assert.strictEqual(resubmitted.json.returnReason, null);
    assert.strictEqual(resubmitted.json.submittedAt, new Date(NOW + 3600 * 1000).toISOString());

    clock.ms = NOW + 7200 * 1000;
    const approved = await api.approve(mark, 'user-ana');
    assert.strictEqual(approved.status, 200, approved.text);
    assert.strictEqual(approved.json.status, 'approved');
    assert.strictEqual(approved.json.approvedBy, 'user-mark');
    assert.strictEqual(approved.json.approvedAt, new Date(NOW + 7200 * 1000).toISOString());
    assert.strictEqual(approved.json.total_hours, '24.00');

    assert.strictEqual((await api.approve(mark, 'user-ana')).status, 409);
    assert.strictEqual((await api.giveBack(mark, 'user-ana', 'late')).status, 409);
    assert.strictEqual((await api.add(ana, { day: day(3), hours: 1, project: 'Website' })).status, 423);
    const never = await api.approve(mark, 'user-ben');
    assert.strictEqual(never.status, 409, 'a week nobody wrote to is not submitted');
    assert.strictEqual(never.json?.error?.code, 'NOT_SUBMITTED');
  });
});
