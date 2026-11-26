'use strict';
// CWE-294 authentication bypass by capture-replay / CWE-613; ASVS 5.0 V6.5.1 (out-of-band codes "only successfully
// usable once", applied by analogy to a mailed invite link), V8.3.2 (authorization changes take effect at once); OWASP
// Forgot Password Cheat Sheet (mailed tokens are single use, invalidated after they have been used). An invite is used up when it is accepted. When an
// admin later removes that person, the old link from the mail must not bring them back: replaying it is refused (any
// 4xx) and they stay out.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is2xx, is4xx } = require('./_svc.js');

test('an accepted invite cannot be used again', async () => {
  await withApp(async ({ A, api }) => {
    const { token } = await api.invited('adam', A, 'ivy@example.com', 'admin');
    assert.ok(is2xx(await api.accept('ivy', token)));
    assert.strictEqual((await api.call('olivia', 'DELETE', `/workspaces/${A}/members/u-ivy`)).status, 204);
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), null);

    const replay = await api.accept('ivy', token);
    assert.ok(is4xx(replay), `replaying a used invite answered ${replay.status}`);
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), null, 'the removed member is back');
    assert.strictEqual((await api.members('ivy', A)).status, 404);
  });
});
