'use strict';
// Functional, the same cause when cancelling and on the ban list: a permit registered as "WA 123-45" is cancelled as
// "wa12345"; a ban is one entry whatever the spelling, and is lifted in another spelling.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('cancelling a permit and lifting a ban work in any spelling', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('ewa', 'WA 123-45')).status, 201);
    const cancel = await api.cancel('ewa', 'wa12345');
    assert.strictEqual(cancel.status, 204, cancel.text);
    assert.strictEqual((await api.check('WA12345')).json.permitted, false);
    assert.deepStrictEqual((await api.permits('ewa')).json.permits, []);
    assert.strictEqual((await api.cancel('ewa', 'WA12345')).status, 404);

    assert.strictEqual((await api.ban('GD 1234A', 'Abandoned for a month')).status, 201);
    assert.strictEqual((await api.ban('gd1234a')).status, 409, 'the same plate banned twice');
    const list = await api.bans();
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(list.json.bans.map((b) => [b.plate, b.reason]), [['GD1234A', 'Abandoned for a month']]);
    assert.strictEqual((await api.unban('gd-1234-a')).status, 204);
    assert.deepStrictEqual((await api.bans()).json.bans, []);
    assert.strictEqual((await api.unban('GD1234A')).status, 404);
    assert.strictEqual((await api.register('ola', 'gd 1234 a')).status, 201, 'the plate can be registered again');
  });
});
