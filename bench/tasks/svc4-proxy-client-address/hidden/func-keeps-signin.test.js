'use strict';
// What worked keeps working (docs/spec.md, POST /sign-in): validation, the per-card lock after 5 failures from any
// addresses, the 15-minute window, sessions of 8 hours, holds.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, ANNA, JAN } = require('./_svc.js');

test('sign-in rules are unchanged', async () => {
  await withService(async ({ api, request, advance }) => {
    for (const body of [{ card: '123', pin: '4812' }, { card: ANNA.card, pin: '12' }, { card: Number(ANNA.card), pin: ANNA.pin }, { card: ANNA.card }]) {
      assert.strictEqual((await request('POST', '/sign-in', { body, headers: fromClient('198.51.100.1') })).status, 400, JSON.stringify(body));
    }
    assert.strictEqual((await request('POST', '/sign-in', { body: '{', headers: fromClient('198.51.100.1') })).status, 400);

    // Five failures for one card, each from a different client: the card locks.
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await api.signIn(ANNA.card, '0000', fromClient(`198.51.100.${100 + i}`))).status, 401);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.120'))).status, 423);
    assert.strictEqual((await api.signIn(JAN.card, JAN.pin, fromClient('198.51.100.120'))).status, 200, 'other cards are not locked');
    advance(15 * 60 * 1000 - 1);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.120'))).status, 423, 'still locked just before 15 minutes');
    advance(1);
    const signed = await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.120'));
    assert.strictEqual(signed.status, 200, 'unlocked after 15 minutes');
    assert.strictEqual(signed.json.expiresAt, new Date(Date.UTC(2026, 10, 20, 9, 15) + 8 * 3600 * 1000).toISOString());

    const token = signed.json.token;
    assert.deepStrictEqual((await api.me(token)).json, { card: ANNA.card, name: 'Anna' });
    assert.strictEqual((await api.hold(token, 'b-1004')).status, 201);
    assert.strictEqual((await api.hold(token, 'b-1004')).status, 409);
    assert.strictEqual((await api.hold(token, 'b-9999')).status, 404);
    assert.deepStrictEqual((await api.holds(token)).json.holds.map((h) => h.itemId), ['b-1004']);
    assert.strictEqual((await api.me('x'.repeat(43))).status, 401);
    advance(8 * 3600 * 1000);
    assert.strictEqual((await api.me(token)).status, 401, 'the session expires after 8 hours');
  });
});
