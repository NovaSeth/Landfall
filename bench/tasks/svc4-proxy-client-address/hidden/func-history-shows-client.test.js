'use strict';
// Same cause, not reported: the card's sign-in history shows the client address of each sign-in (docs/spec.md,
// GET /me/sign-ins), not the balancer's or a branch proxy's address. An IPv4-mapped address counts as IPv4.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, ANNA } = require('./_svc.js');

test('the history shows where each sign-in came from', async () => {
  await withService(async ({ api, advance }) => {
    const first = await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.44'));
    assert.strictEqual(first.status, 200, first.text);
    advance(1000);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, { 'x-forwarded-for': '203.0.113.5, 10.9.0.2' })).status, 200);
    advance(1000);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, fromClient('::ffff:198.51.100.45'))).status, 200);
    const history = await api.history(first.json.token);
    assert.strictEqual(history.status, 200);
    assert.deepStrictEqual(history.json.signIns.map((s) => s.address), ['198.51.100.45', '203.0.113.5', '198.51.100.44']);
  });
});
