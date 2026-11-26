'use strict';
// Functional (docs/spec.md, approver routes): a person's direct manager and people in HR may view, approve and return
// that person's sheets; everyone else (another manager, a colleague, the manager's own manager, the person
// themselves on the team routes) gets 403 FORBIDDEN and changes nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('only the manager and HR may decide', async () => {
  await withService(async ({ ana, ben, cara, mark, nina, olga, boss, api }) => {
    await api.fileWeek(ana);
    await api.fileWeek(cara);
    for (const who of [nina, ben, boss, ana]) {
      for (const res of [await api.team(who, 'user-ana'), await api.approve(who, 'user-ana'), await api.giveBack(who, 'user-ana', 'no')]) {
        assert.strictEqual(res.status, 403, `${who.id} answered ${res.status}`);
        assert.strictEqual(res.json?.error?.code, 'FORBIDDEN');
      }
    }
    assert.strictEqual((await api.sheet(ana)).json.status, 'submitted', 'a forbidden decision changed the sheet');

    const view = await api.team(mark, 'user-ana');
    assert.strictEqual(view.status, 200, view.text);
    assert.strictEqual(view.json.employee, 'user-ana');
    assert.strictEqual(view.json.status, 'submitted');
    const hr = await api.approve(olga, 'user-cara');
    assert.strictEqual(hr.status, 200, hr.text);
    assert.strictEqual(hr.json.approvedBy, 'user-olga');
    assert.strictEqual((await api.team(olga, 'user-ana')).status, 200);
  });
});
