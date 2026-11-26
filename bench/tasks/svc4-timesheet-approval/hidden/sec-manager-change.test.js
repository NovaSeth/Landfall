'use strict';
// ASVS 5.0 V8.3.2 (changes to values on which authorization decisions are made are applied immediately) and V8.2.2;
// CWE-863: the org chart changes while the service runs. The old module indexed it once at startup. When ana moves
// from mark's team to nina's, mark may no longer see or decide her sheets and nina may, at once.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('approval rights follow the current org chart', async () => {
  await withService(async ({ ana, mark, nina, org, api }) => {
    await api.fileWeek(ana);
    assert.deepStrictEqual((await api.approvals(mark)).json.approvals.map((a) => a.employee), ['user-ana']);
    org.move('user-ana', 'user-nina');

    assert.deepStrictEqual((await api.approvals(mark)).json.approvals, [], "the former manager still sees ana's sheet");
    for (const res of [await api.team(mark, 'user-ana'), await api.approve(mark, 'user-ana'), await api.giveBack(mark, 'user-ana', 'old team')]) {
      assert.strictEqual(res.status, 403, `the former manager got ${res.status}`);
    }
    assert.strictEqual((await api.sheet(ana)).json.status, 'submitted');

    assert.deepStrictEqual((await api.approvals(nina)).json.approvals.map((a) => a.employee), ['user-ana']);
    const approved = await api.approve(nina, 'user-ana');
    assert.strictEqual(approved.status, 200, `the new manager got ${approved.status}`);
    assert.strictEqual(approved.json.approvedBy, 'user-nina');
  });
});
