'use strict';
// Separation of duties (ASVS 5.0 V2.3.5 multi-user approval of high-value flows, V8.2.2; CWE-284, CWE-863): payroll
// pays approved hours, so approving is a second person's check. Someone in HR approves other people's timesheets,
// but neither approves nor returns their own (any 4xx, and the sheet stays submitted); their own manager still can.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('nobody approves their own timesheet', async () => {
  await withService(async ({ olga, boss, ben, api }) => {
    await api.fileWeek(olga, [[0, 8], [1, 8]]);
    const self = await api.approve(olga, 'user-olga');
    assert.ok(is4xx(self), `approving one's own sheet answered ${self.status}`);
    const back = await api.giveBack(olga, 'user-olga', 'self');
    assert.ok(is4xx(back), `returning one's own sheet answered ${back.status}`);
    const sheet = await api.sheet(olga);
    assert.strictEqual(sheet.json.status, 'submitted');
    assert.strictEqual(sheet.json.approvedBy, null);

    const manager = await api.approve(boss, 'user-olga');
    assert.strictEqual(manager.status, 200, manager.text);
    assert.strictEqual(manager.json.approvedBy, 'user-boss');

    await api.fileWeek(ben);
    assert.strictEqual((await api.approve(olga, 'user-ben')).status, 200, "HR still approves other people's sheets");
  });
});
