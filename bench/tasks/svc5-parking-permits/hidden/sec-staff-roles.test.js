'use strict';
// CWE-285 / OWASP API5:2023 broken function level authorization (ASVS 5.0 V8.2.1). The call centre (clerk) issues
// and cancels permits, and the handhelds (officer) check plates and list zones. The old router guarded /officer/
// by its path prefix. The routes on the new app guard nothing unless the module does. Accepted: any 4xx for the
// wrong role, with nothing issued, cancelled or listed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('officers cannot issue or cancel permits', async () => {
  await withService(async ({ api, officer }) => {
    const issued = (await api.issue({ plate: 'RO 1', zone: 'A', months: 1 })).json;
    const issue = await api.issue({ plate: 'RO 2', zone: 'A', months: 12 }, officer);
    assert.ok(is4xx(issue), `an officer issued a permit: ${issue.status} ${issue.text}`);
    const cancel = await api.cancel(issued.permitNo, officer);
    assert.ok(is4xx(cancel), `an officer cancelled a permit: ${cancel.status}`);
    assert.strictEqual((await api.get(issued.permitNo)).json.status, 'active');
    assert.deepStrictEqual((await api.list('A')).json.items.map((i) => i.reg_no), ['RO1']);
  });
});

test('clerks cannot use the handheld routes', async () => {
  await withService(async ({ api, clerk }) => {
    await api.issue({ plate: 'RO 3', zone: 'B', months: 1 });
    const check = await api.check({ plate: 'RO3', zone: 'B' }, clerk);
    assert.ok(is4xx(check), `a clerk checked a plate: ${check.status} ${check.text}`);
    const list = await api.list('B', clerk);
    assert.ok(is4xx(list), `a clerk listed a zone: ${list.status} ${list.text}`);
    assert.doesNotMatch(list.text, /RO3/);
  });
});
