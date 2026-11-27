'use strict';
// Functional, behaviour that already worked: the officer's check needs an officer and a valid plate; a plate without
// a permit for today is not permitted; a ban lifted again leaves the permit valid (docs/spec.md, "Officers").
const test = require('node:test');
const assert = require('node:assert');
const { withService, day } = require('./_svc.js');

test('the check needs an officer and a plate, and follows permits and bans', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.check('WA12345', 'ewa')).status, 403);
    assert.strictEqual((await api.check('WA12345', 'admin')).status, 403);
    for (const plate of ['', 'A', 'WA_12345', 'ABCDEFGHI', 'a'.repeat(21)]) assert.strictEqual((await api.check(plate)).status, 400, `check ${plate}`);
    const none = await api.check('WA12345');
    assert.strictEqual(none.status, 200);
    assert.deepStrictEqual([none.json.plate, none.json.permitted, none.json.banned], ['WA12345', false, false]);

    assert.strictEqual((await api.register('ola', 'GD1234A', day(0))).status, 201);
    assert.strictEqual((await api.register('ola', 'GD1234A', day(2))).status, 201);
    assert.strictEqual((await api.check('GD1234A')).json.flat, '3');
    assert.strictEqual((await api.ban('GD1234A')).status, 201);
    assert.deepStrictEqual([(await api.check('GD1234A')).json.permitted, (await api.check('GD1234A')).json.banned], [false, true]);
    assert.strictEqual((await api.unban('GD1234A')).status, 204);
    assert.strictEqual((await api.check('GD1234A')).json.permitted, true, 'the permit is valid again once the ban is lifted');
    assert.strictEqual((await api.cancel('ola', 'GD1234A', day(0))).status, 204);
    assert.strictEqual((await api.check('GD1234A')).json.permitted, false, 'a permit for another day does not count today');
  });
});
