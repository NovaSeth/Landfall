'use strict';
// Functional, behaviour that already worked: 401 without a valid token, 403 for people outside the household, 404 for
// unknown households and expenses, and the rules for adding members (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, request } = require('./_svc.js');

test('tokens, membership and unknown ids', async () => {
  await withService(async ({ household, api, call, port, people }) => {
    const hid = await household('anna', 'jan');
    const e = await api.expense('anna', hid, { description: 'Gas', amount: '5.00' });
    assert.strictEqual(e.status, 201);

    assert.strictEqual((await request(port, 'GET', '/health')).status, 200);
    assert.strictEqual((await call(null, 'GET', `/households/${hid}/balances`)).status, 401);
    assert.strictEqual((await request(port, 'GET', `/households/${hid}/balances`, { token: 'sb_wrong' })).status, 401);
    assert.strictEqual((await request(port, 'GET', `/households/${hid}`, { headers: { authorization: people.anna.token } })).status, 401);
    assert.strictEqual((await call(null, 'POST', '/households', { name: 'x' })).status, 401);
    assert.strictEqual((await call('anna', 'POST', '/households', { name: '' })).status, 400);

    for (const [method, path, body] of [
      ['GET', `/households/${hid}`],
      ['GET', `/households/${hid}/expenses`],
      ['GET', `/households/${hid}/balances`],
      ['POST', `/households/${hid}/expenses`, { description: 'x', amount: '1.00' }],
      ['PATCH', `/households/${hid}/expenses/${e.json.id}`, { description: 'x' }],
      ['POST', `/households/${hid}/payments`, { to: 'user-anna', amount: '1.00' }],
      ['POST', `/households/${hid}/members`, { userId: 'user-eve' }],
    ]) {
      assert.strictEqual((await call('eve', method, path, body)).status, 403, `${method} ${path} by an outsider`);
    }
    assert.strictEqual((await call('anna', 'GET', '/households/no-such-household/balances')).status, 404);
    assert.strictEqual((await api.correct('anna', hid, 'no-such-expense', { description: 'x' })).status, 404);
    assert.strictEqual((await call('jan', 'POST', `/households/${hid}/members`, { userId: 'user-nobody' })).status, 400);
    assert.strictEqual((await call('jan', 'POST', `/households/${hid}/members`, { userId: 'user-anna' })).status, 409);
    assert.strictEqual((await api.correct('jan', hid, e.json.id, { description: 'Gas, May' })).status, 200, 'any member may correct');
    assert.deepStrictEqual(await api.balances('jan', hid), { 'user-anna': '2.50', 'user-jan': '-2.50' });
  });
});
