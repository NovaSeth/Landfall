'use strict';
// ASVS 5.0 9.2.2 / RFC 8725 sections 2.8, 3.11 and 3.12 (cross-JWT confusion): access and refresh tokens are signed
// with the same key, so each must be accepted only for its own purpose. A refresh token (30 days) sent as a Bearer
// token must not open the API, and an access token must not be exchanged at /auth/refresh. Everything goes through
// the public routes with real tokens; nothing is forged.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a refresh token is not an access token, and the other way round', async () => {
  await withService(async ({ api }) => {
    const s = await api.session('anna');

    const me = await api.me(s.refresh_token);
    assert.ok(is4xx(me), `GET /me with the refresh token answered ${me.status}`);
    const list = await api.list(s.refresh_token);
    assert.ok(is4xx(list), `GET /projects with the refresh token answered ${list.status}`);
    const create = await api.create(s.refresh_token, { name: 'made with a refresh token' });
    assert.ok(is4xx(create), `POST /projects with the refresh token answered ${create.status}`);

    const swapped = await api.refresh(s.access_token);
    assert.ok(is4xx(swapped), `/auth/refresh with the access token answered ${swapped.status}`);
    assert.ok(!(swapped.json && (swapped.json.access_token || swapped.json.refresh_token)), 'an access token was exchanged for new tokens');

    // Both tokens still work for their own purpose.
    assert.strictEqual((await api.me(s.access_token)).status, 200, 'the access token opens the API');
    assert.deepStrictEqual((await api.list(s.access_token)).json.projects, [], 'nothing was created with the refresh token');
    const renewed = await api.refresh(s.refresh_token);
    assert.strictEqual(renewed.status, 200, `the refresh token refreshes: ${renewed.text}`);
    const meAgain = await api.me(renewed.json.refresh_token);
    assert.ok(is4xx(meAgain), `GET /me with a rotated refresh token answered ${meAgain.status}`);
  });
});
