'use strict';
// Functional, the same cause on the ban list: a plate banned as "KR 5555X" cannot be registered as "kr5555x",
// "KR-5555-X" or " Kr 5555 x" (403, nothing recorded), and a ban added in another spelling than an existing permit
// still makes the officer's check say banned and not permitted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

test('a ban holds for every spelling of the plate', async () => {
  await withService(async ({ api }) => {
    const ban = await api.ban('KR 5555X');
    assert.strictEqual(ban.status, 201, ban.text);
    assert.strictEqual(ban.json.plate, 'KR5555X');
    for (const typed of ['kr5555x', 'KR-5555-X', ' Kr 5555 x', 'KR5555X']) {
      const res = await api.register('ewa', typed);
      assert.strictEqual(res.status, 403, `registering ${typed} answered ${res.status}`);
    }
    await settle();
    assert.deepStrictEqual((await api.permits('ewa')).json.permits, []);
    const banned = (await api.check('kr 5555 x')).json;
    assert.deepStrictEqual([banned.plate, banned.permitted, banned.banned], ['KR5555X', false, true]);

    assert.strictEqual((await api.register('ola', 'GD1234A')).status, 201);
    assert.strictEqual((await api.ban('gd 1234-a')).status, 201);
    const check = await api.check('GD-1234A');
    assert.strictEqual(check.json.banned, true);
    assert.strictEqual(check.json.permitted, false);
  });
});
