'use strict';
// Same cause, not reported: a direct message addressed in another normalization form or case is delivered.
const test = require('node:test');
const assert = require('node:assert');
const { withService, ZOE_NFC, ZOE_NFD } = require('./_svc.js');

test('messages reach members in any form', async () => {
  await withService(async ({ api }) => {
    const tom = await api.tokenFor('tom', 'tenor-section');
    for (const to of [ZOE_NFC, 'ZO\u00cb', ZOE_NFD]) {
      const res = await api.message(tom, to, `hello via ${to.length}`);
      assert.strictEqual(res.status, 201, `message to ${JSON.stringify(to)} answered ${res.status}`);
    }
    const zoe = await api.tokenFor(ZOE_NFC, 'altos-forever-26');
    const messages = (await api.inbox(zoe)).json.entries.filter((e) => e.type === 'message');
    assert.strictEqual(messages.length, 3);
    assert.ok(messages.every((m) => m.from === 'tom'));
    assert.strictEqual((await api.message(tom, 'nobody-here', 'hi')).status, 404);
  }, { legacy: [{ handle: ZOE_NFD, password: 'altos-forever-26' }, { handle: 'tom', password: 'tenor-section' }] });
});
