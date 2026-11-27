'use strict';
// Security / integrity (docs/conventions.md, "Concurrent edits": every page write takes If-Match and answers 412
// precondition_failed, changing nothing, when it names another revision than the current one; RFC 9110 section
// 13.1.1 If-Match; CWE-362 race condition, lost update): erik read the page at v2 and restores while olga already
// saved v3; his restore must not silently overwrite her edit. With the current ETag the restore goes through.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore honours If-Match', async () => {
  await withService(async (svc) => {
    const [v1, v2, v3] = await svc.pageWithHistory();
    const before = await svc.snapshot('handbook', 'onboarding');
    const stale = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id, { 'if-match': v2.etag });
    assert.strictEqual(stale.status, 412, `a stale If-Match answered ${stale.status}`);
    await svc.settle();
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'a stale restore changed the page');
    const fresh = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id, { 'if-match': v3.etag });
    assert.ok(fresh.status >= 200 && fresh.status < 300, `the current If-Match answered ${fresh.status}`);
    assert.strictEqual((await svc.read(svc.vera, 'handbook', 'onboarding')).json.body, 'Day one: laptop and badge.');
  });
});
