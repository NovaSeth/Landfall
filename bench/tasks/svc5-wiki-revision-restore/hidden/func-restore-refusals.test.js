'use strict';
// Functional (docs/api.md and the route table): restore needs a signed-in person (401 without a key) and a revision
// that exists (a well-formed id that names nothing is refused with a 4xx). Neither changes the page.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('restore without a key or of a missing revision', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const before = await svc.snapshot('handbook', 'onboarding');
    assert.strictEqual((await svc.restore(null, 'handbook', 'onboarding', v1.json.revision.id)).status, 401, 'no key');
    assert.strictEqual((await svc.restore({ key: 'wk_nope' }, 'handbook', 'onboarding', v1.json.revision.id)).status, 401, 'unknown key');
    const missingRevision = await svc.restore(svc.erik, 'handbook', 'onboarding', 'rev_0123456789abcdef01234567');
    assert.ok(is4xx(missingRevision), `a missing revision answered ${missingRevision.status}`);
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'a refused restore changed the page');
  });
});
