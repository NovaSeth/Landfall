'use strict';
// CWE-362 / CWE-367 (RFC 6749 sections 4.1.2 and 10.5: a code is used once; ASVS 5.0 V15.4.2, V2.3.3): the old Map
// answered synchronously, so checking the pairing and marking it used could not interleave. On the asynchronous
// store, with every call taking a few milliseconds, eight polls of an approved device code sent at the same moment
// must yield exactly one token, and an approval and two other decisions sent at the same moment must decide the
// pairing exactly once, with the token (if any) for the person whose decision won.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('one device code yields one token', async () => {
  await withService(async ({ anna, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    assert.strictEqual((await api.approve(anna.key, code.user_code)).status, 200);
    clock.advance(10);
    const polls = await Promise.all(Array.from({ length: 8 }, () => api.token(code.device_code)));
    const tokens = polls.filter((p) => p.status === 200);
    assert.strictEqual(tokens.length, 1, `${tokens.length} of 8 simultaneous polls received a token`);
    for (const p of polls.filter((x) => x.status !== 200)) {
      assert.strictEqual(p.status, 400, p.text);
      assert.ok(['slow_down', 'invalid_grant'].includes(p.json?.error), `unexpected ${p.text}`);
    }
  }, { wrapStore: slowStore });
});

test('a pairing is decided once', async () => {
  await withService(async ({ anna, jan, mia, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    const decisions = await Promise.all([
      api.approve(anna.key, code.user_code, true),
      api.approve(jan.key, code.user_code, false),
      api.approve(mia.key, code.user_code, true),
    ]);
    const won = decisions.map((d, i) => [d, i]).filter(([d]) => d.status === 200);
    assert.strictEqual(won.length, 1, `${won.length} of 3 simultaneous decisions succeeded (${decisions.map((d) => d.status).join(', ')})`);
    for (const d of decisions.filter((x) => x.status !== 200)) assert.strictEqual(d.status, 409, d.text);
    const [winner, index] = won[0];
    clock.advance(10);
    const poll = await api.token(code.device_code);
    if (winner.json.status === 'denied') {
      assert.strictEqual(poll.json?.error, 'access_denied');
    } else {
      assert.strictEqual(poll.status, 200, poll.text);
      const me = await api.me(poll.json.access_token);
      assert.strictEqual(me.json.userId, ['user-anna', 'user-jan', 'user-mia'][index], 'the token belongs to someone whose decision lost');
    }
  }, { wrapStore: slowStore });
});
