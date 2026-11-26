'use strict';
// Same cause, not reported: the dashboard is the member's own data (name, balance, bookings), and anyone without a
// valid token gets 401, even right after a member's dashboard was served.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('each member sees their own dashboard', async () => {
  await withService(async ({ api, members }) => {
    assert.strictEqual((await api.book(members.ania, 'c-tue-tech')).status, 201);
    const ania = await api.get('/dashboard', members.ania);
    assert.strictEqual(ania.status, 200);
    assert.deepStrictEqual([ania.json.member.name, ania.json.balance, ania.json.bookings.map((b) => b.classId)], ['Ania Kowalska', 4, ['c-tue-tech']]);
    const ben = await api.get('/dashboard', members.ben);
    assert.strictEqual(ben.status, 200);
    assert.deepStrictEqual([ben.json.member.name, ben.json.balance, ben.json.bookings], ['Ben Okafor', 2, []], "Ben saw someone else's dashboard");
    assert.strictEqual((await api.get('/dashboard')).status, 401, 'no token, but a dashboard came back');
    assert.strictEqual((await api.get('/dashboard', 'lt_not-a-real-token')).status, 401);
  });
});
