'use strict';
// RFC 6749 section 4.1.3 and RFC 8628 section 3.4 (ASVS 5.0 V6.6.2: out-of-band codes are bound to the request they
// were issued for; CWE-863): a device code may only be redeemed by the client it was issued to. A kiosk app that got
// hold of a TV's device code must receive no token for it (any 4xx without a token), and the TV still receives its
// own token afterwards.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a device code cannot be redeemed by another app", async () => {
  await withService(async ({ anna, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    assert.strictEqual((await api.approve(anna.key, code.user_code)).status, 200);
    clock.advance(10);
    const stolen = await api.token(code.device_code, 'kiosk');
    assert.ok(is4xx(stolen), `the other app's poll answered ${stolen.status}`);
    assert.ok(!stolen.json || !('access_token' in stolen.json), `the other app received a token: ${stolen.text}`);

    clock.advance(30);
    const own = await api.token(code.device_code, 'tv-app');
    assert.strictEqual(own.status, 200, `the right app no longer gets its token: ${own.text}`);
    const me = await api.me(own.json.access_token);
    assert.strictEqual(me.json.clientId, 'tv-app');
  });
});
