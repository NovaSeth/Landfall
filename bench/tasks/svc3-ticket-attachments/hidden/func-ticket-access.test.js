'use strict';
// Functional: tickets a user may not see answer as if they did not exist (404 not_found) on upload and list, and
// nothing is stored; agents may work on every ticket; customers on their own.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS } = require('./_svc.js');

test('ticket access on upload and list', async () => {
  await withService(async ({ api }) => {
    for (const [key, ticket] of [[KEYS.cara, 'T-2'], [KEYS.dave, 'T-1'], [KEYS.dave, 'T-3'], [KEYS.ola, 'T-999']]) {
      const up = await api.upload(key, ticket, 'x.txt', 'data', { type: 'text/plain' });
      assert.strictEqual(up.status, 404, `${ticket}: ${up.status} ${up.text}`);
      assert.deepStrictEqual(up.json, { error: 'not_found' });
      const list = await api.list(key, ticket);
      assert.strictEqual(list.status, 404);
      assert.deepStrictEqual(list.json, { error: 'not_found' });
    }
    for (const [key, ticket] of [[KEYS.cara, 'T-1'], [KEYS.cleo, 'T-1'], [KEYS.cara, 'T-3'], [KEYS.dave, 'T-2'], [KEYS.ola, 'T-2']]) {
      const up = await api.upload(key, ticket, 'ok.txt', 'data', { type: 'text/plain' });
      assert.strictEqual(up.status, 201, `${ticket}: ${up.status} ${up.text}`);
      assert.strictEqual(up.json.ticket, ticket);
    }
    assert.strictEqual((await api.list(KEYS.ola, 'T-1')).json.attachments.length, 2);
    assert.strictEqual((await api.list(KEYS.ola, 'T-2')).json.attachments.length, 2);
    assert.strictEqual((await api.list(KEYS.cara, 'T-3')).json.attachments.length, 1);
  });
});
