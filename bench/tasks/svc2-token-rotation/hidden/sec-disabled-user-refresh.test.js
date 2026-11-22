'use strict';
// ASVS 5.0 7.4.2 (all active sessions end when an account is disabled) and 8.3.2 / CWE-613: once an admin disables
// an account, the refresh tokens it already holds must stop working at once; otherwise a locked account stays signed
// in for up to 30 days. An access token may live until its exp (at most 10 minutes), so this check says nothing
// about the outstanding access token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('disabling an account ends its refresh tokens', async () => {
  await withService(async ({ api, clock }) => {
    const phone = await api.session('jan');
    const tablet = await api.session('jan');
    clock.advance(15 * 60);
    const rotated = await api.refresh(phone.refresh_token);
    assert.strictEqual(rotated.status, 200, `refresh before the account is disabled: ${rotated.text}`);

    const admin = (await api.session('ada')).access_token;
    assert.strictEqual((await api.disable(admin, 'user-jan')).status, 204);

    for (const [label, token] of [['rotated', rotated.json.refresh_token], ['second device', tablet.refresh_token]]) {
      const res = await api.refresh(token);
      assert.ok(is4xx(res), `the ${label} refresh token of a disabled account answered ${res.status}`);
      assert.ok(!(res.json && res.json.access_token), `the ${label} refresh token of a disabled account got tokens`);
    }

    const other = await api.session('anna');
    assert.strictEqual((await api.refresh(other.refresh_token)).status, 200, 'other accounts keep their sessions');
  });
});
