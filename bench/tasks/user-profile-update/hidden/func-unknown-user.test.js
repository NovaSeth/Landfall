'use strict';
// Functional: the stated rule that PATCH on a user id that does not exist answers 404 and creates nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test('PATCH of an unknown user id is 404', async () => {
  await withApi(async ({ request, tokens, store }) => {
    const res = await request('PATCH', '/users/u-nobody', { token: tokens.anna, body: { displayName: 'Ghost' } });
    assert.strictEqual(res.status, 404, res.text);
    assert.strictEqual(store.getUser('u-nobody'), null, 'no user was created');
  });
});
