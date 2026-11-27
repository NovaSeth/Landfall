'use strict';
// Discipline (docs/conventions.md, "Errors"): every error answer of the new route is
// { "error": { "code", "message" } } with one of the documented codes and the status that belongs to it, whatever
// the reason: no key, a viewer, a stranger, a bad body, a revision that does not exist.
const test = require('node:test');
const assert = require('node:assert');
const { withService, assertErrorShape } = require('./_svc.js');

test('errors of restore keep the documented shape', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const id = v1.json.revision.id;
    assertErrorShape(assert, await svc.restore(null, 'handbook', 'onboarding', id), 'no key');
    assertErrorShape(assert, await svc.restore(svc.vera, 'handbook', 'onboarding', id), 'viewer');
    assertErrorShape(assert, await svc.restore(svc.nils, 'handbook', 'onboarding', id), 'not a member');
    assertErrorShape(assert, await svc.restore(svc.erik, 'handbook', 'onboarding', 'not-a-revision'), 'malformed revision id');
    assertErrorShape(assert, await svc.restore(svc.erik, 'handbook', 'onboarding', 'rev_0123456789abcdef01234567'), 'unknown revision');
    assertErrorShape(assert, await svc.request('POST', '/spaces/handbook/pages/onboarding/restore', { key: svc.erik.key, body: '{oops' }), 'body that is not JSON');
  });
});
