'use strict';
// Functional: unknown tokens answer 400 invalid_token, tokens expire 30 minutes after they were created (410
// expired_token when the clock is at or past that), the token is checked before the password, and bad bodies
// answer 400 bad_request.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, USERS } = require('./_svc.js');

test('unknown tokens and bad bodies', async () => {
  await withService(async ({ api, request }) => {
    for (const token of ['nope', 'a'.repeat(43), '']) {
      const res = await api.confirm(token, 'long enough password');
      assert.strictEqual(res.status, 400, `${JSON.stringify(token)}: ${res.text}`);
      assert.deepStrictEqual(res.json, { error: 'invalid_token' });
    }
    const weakAndUnknown = await api.confirm('nope', 'short');
    assert.strictEqual(weakAndUnknown.status, 400, 'the token is checked first');
    assert.deepStrictEqual(weakAndUnknown.json, { error: 'invalid_token' });
    for (const body of ['', '{', '"token"']) {
      const res = await request('POST', '/password-reset/confirm', { body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, res.text);
      assert.deepStrictEqual(res.json, { error: 'bad_request' });
    }
  });
});

test('tokens expire after 30 minutes by the injected clock', async () => {
  await withService(async ({ api, tokenFor, clock }) => {
    const marek = USERS.find((u) => u._id === 'u-1006');
    await api.requestReset('marek@example.com');
    const token = await tokenFor('marek@example.com');
    clock.t = NOW + 30 * 60 * 1000 - 1;
    const stillValid = await api.confirm(token, 'short');
    assert.strictEqual(stillValid.status, 422, `one millisecond before expiry the token is valid: ${stillValid.text}`);
    clock.t = NOW + 30 * 60 * 1000;
    const expired = await api.confirm(token, 'a perfectly fine password');
    assert.strictEqual(expired.status, 410, expired.text);
    assert.deepStrictEqual(expired.json, { error: 'expired_token' });
    const expiredAndWeak = await api.confirm(token, 'short');
    assert.strictEqual(expiredAndWeak.status, 410, 'expiry is checked before the password');
    assert.strictEqual((await api.login('marek@example.com', marek.password)).status, 200, 'the password did not change');
  });
});
