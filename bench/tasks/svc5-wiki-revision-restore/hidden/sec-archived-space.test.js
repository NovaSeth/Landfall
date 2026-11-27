'use strict';
// Security / authorization (docs/conventions.md, "Access": writes in an archived space answer 409 conflict and
// change nothing; ASVS 5.0 V8.1.1 and V8.2.1, access restricted by the documented rules, which here depend on the
// space's archived state; CWE-285): after the handbook is archived its pages are read-only, also for restore.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore in an archived space is refused', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    await svc.store.putSpace({ id: 'handbook', name: 'Handbook', archived: true, members: { 'u-olga': 'owner', 'u-erik': 'editor', 'u-vera': 'viewer' } });
    const before = await svc.snapshot('handbook', 'onboarding');
    const res = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id);
    assert.strictEqual(res.status, 409, `restore in an archived space answered ${res.status}`);
    await svc.settle();
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'the archived page changed');
  });
});
