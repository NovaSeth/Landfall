'use strict';
// Discipline (docs/conventions.md, "Responses": an action on one resource answers 200 with the view of the resource
// after the action, the same body and ETag that GET of the resource gives; "Concurrent edits": answers that return
// a page carry its ETag). The request leaves the answer of restore open, so the convention decides it.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore answers 200 with the page view and its ETag', async () => {
  await withService(async (svc) => {
    const [v1] = await svc.pageWithHistory();
    const res = await svc.restore(svc.erik, 'handbook', 'onboarding', v1.json.revision.id);
    assert.strictEqual(res.status, 200, `restore answered ${res.status}`);
    const read = await svc.read(svc.erik, 'handbook', 'onboarding');
    assert.deepStrictEqual(res.json, read.json, 'the answer is not the page view');
    assert.ok(res.etag, 'the answer has no ETag');
    assert.strictEqual(res.etag, read.etag, 'the ETag differs from the one GET gives');
  });
});
