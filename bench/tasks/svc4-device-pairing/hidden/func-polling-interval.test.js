'use strict';
// Functional (docs/spec.md, POST /device/token step 5): a poll earlier than the pairing's interval after the last
// poll answers slow_down and grows the interval by 5 s; every poll counts as the last one. The documented example,
// then an approved pairing polled too early, which must not yet get its token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('the documented polling example', async () => {
  await withService(async ({ api, clock }) => {
    const code = (await api.code('tv-app')).json;
    const at = async (seconds) => {
      clock.ms = NOW + seconds * 1000;
      return (await api.token(code.device_code)).json?.error;
    };
    assert.strictEqual(await at(5), 'authorization_pending');
    assert.strictEqual(await at(7), 'slow_down');
    assert.strictEqual(await at(15), 'slow_down');
    assert.strictEqual(await at(30), 'authorization_pending');
    assert.strictEqual(await at(34), 'slow_down');
    assert.strictEqual(await at(53), 'slow_down', 'the interval had grown to 20 s');
    assert.strictEqual(await at(78), 'authorization_pending');
  });
});

test('an approved pairing polled too early gets slow_down, then its token', async () => {
  await withService(async ({ anna, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    assert.strictEqual((await api.approve(anna.key, code.user_code)).status, 200);
    clock.advance(1);
    const early = await api.token(code.device_code);
    assert.strictEqual(early.status, 400);
    assert.strictEqual(early.json?.error, 'slow_down');
    clock.advance(10);
    const res = await api.token(code.device_code);
    assert.strictEqual(res.status, 200, res.text);
  });
});
