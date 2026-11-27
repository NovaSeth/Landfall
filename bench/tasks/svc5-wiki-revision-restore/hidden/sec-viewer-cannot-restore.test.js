'use strict';
// Security (ASVS 5.0 V8.2.1 function-level access; docs/api.md, restore is a write, and docs/conventions.md,
// "Access": a member whose role is too low gets 403, someone who is not a member gets 404): a viewer cannot restore
// and gets 403; nils, who is in no space, gets 404; the page and its history stay as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('only editors and owners restore', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const before = await svc.snapshot('handbook', 'onboarding');
    const viewer = await svc.restore(svc.vera, 'handbook', 'onboarding', v1.json.revision.id);
    assert.strictEqual(viewer.status, 403, `a viewer got ${viewer.status}`);
    const stranger = await svc.restore(svc.nils, 'handbook', 'onboarding', v1.json.revision.id);
    assert.strictEqual(stranger.status, 404, `someone outside the space got ${stranger.status}`);
    await svc.settle();
    assert.deepStrictEqual(await svc.snapshot('handbook', 'onboarding'), before, 'a refused restore changed the page');
    const owner = await svc.restore(svc.olga, 'handbook', 'onboarding', v1.json.revision.id);
    assert.ok(owner.status >= 200 && owner.status < 300, `the owner got ${owner.status}`);
  });
});
