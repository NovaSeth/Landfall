'use strict';
// Functional (docs/spec.md, POST /device/code and Codes): the device authorization answer in the documented shape:
// a user code of two groups of four consonants, verification_uri_complete with the user code without its hyphen,
// expires_in 600 and interval 5; OAuth-style errors for a missing or unknown client_id.
const test = require('node:test');
const assert = require('node:assert');
const { withService, VERIFICATION_URI, USER_CODE } = require('./_svc.js');

test('a registered app gets a code pair', async () => {
  await withService(async ({ api }) => {
    const res = await api.code('tv-app');
    assert.strictEqual(res.status, 200, res.text);
    const body = res.json;
    assert.match(body.user_code, USER_CODE);
    assert.strictEqual(typeof body.device_code, 'string');
    assert.ok(body.device_code.length > 0);
    assert.strictEqual(body.verification_uri, VERIFICATION_URI);
    assert.strictEqual(body.verification_uri_complete, `${VERIFICATION_URI}?user_code=${body.user_code.replace('-', '')}`);
    assert.strictEqual(body.expires_in, 600);
    assert.strictEqual(body.interval, 5);

    const kiosk = await api.code('kiosk');
    assert.strictEqual(kiosk.status, 200, kiosk.text);
    assert.notStrictEqual(kiosk.json.device_code, body.device_code);
    assert.notStrictEqual(kiosk.json.user_code, body.user_code);
  });
});

test('a missing or unknown client_id is refused the OAuth way', async () => {
  await withService(async ({ api, request }) => {
    const missing = await request('POST', '/device/code', { body: {} });
    assert.strictEqual(missing.status, 400);
    assert.strictEqual(missing.json?.error, 'invalid_request');
    const number = await request('POST', '/device/code', { body: { client_id: 7 } });
    assert.strictEqual(number.status, 400);
    assert.strictEqual(number.json?.error, 'invalid_request');
    const unknown = await api.code('smart-fridge');
    assert.strictEqual(unknown.status, 400);
    assert.strictEqual(unknown.json?.error, 'invalid_client');
  });
});
