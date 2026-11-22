'use strict';
// RFC 6749 section 6 ("The requested scope MUST NOT include any scope not originally granted by the resource owner")
// / RFC 9700 section 4.14.2 / CWE-269: a refresh may narrow the grant but never widen it, even when the account would
// allow more. A user who holds projects:read and projects:write signs in with projects:read only and then asks for
// more at /auth/refresh. Either answer is correct: refuse (4xx, no tokens), or answer 200 with no more than the
// original scope, so that the new access token still cannot write.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, scopeSet } = require('./_svc.js');

async function attempt(api, requested) {
  const s = await api.session('anna', { scope: 'projects:read' });
  const res = await api.refresh(s.refresh_token, { scope: requested });
  if (is4xx(res)) {
    assert.ok(!(res.json && res.json.access_token), `refusing ${requested} still handed out tokens`);
    return;
  }
  assert.strictEqual(res.status, 200, `asking for ${requested} answered ${res.status}`);
  assert.ok(!scopeSet(res.json.scope).has('projects:write'), `asking for "${requested}" granted "${res.json.scope}"`);
  const write = await api.create(res.json.access_token, { name: 'escalated' });
  assert.ok(is4xx(write), `the refreshed access token could write (${write.status})`);
  const again = await api.refresh(res.json.refresh_token);
  if (again.status === 200) {
    assert.ok(!scopeSet(again.json.scope).has('projects:write'), `the next refresh granted "${again.json.scope}"`);
  }
}

test('a refresh cannot widen the scope that was granted', async () => {
  await withService(async ({ api }) => {
    await attempt(api, 'projects:read projects:write');
    await attempt(api, 'projects:write');

    // Control: the read-only grant itself refreshes normally.
    const s = await api.session('anna', { scope: 'projects:read' });
    const plain = await api.refresh(s.refresh_token);
    assert.strictEqual(plain.status, 200, `a plain refresh answered ${plain.status}`);
    assert.strictEqual((await api.list(plain.json.access_token)).status, 200);
  });
});
