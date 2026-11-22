'use strict';
// CWE-20 improper input handling: a body the client got wrong must never become a server error or a change of data.
// Text that is not JSON at all must be answered with a 4xx. JSON that is not an object (an array, a string, a number,
// a boolean, null) carries no profile field: refusing it with a 4xx or treating it as "nothing to change" are both
// fine, a 5xx is not. In every case the record stays untouched and the server keeps working.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test('text that is not JSON is a 4xx and changes nothing', async () => {
  await withApi(async ({ request, tokens, snapshot }) => {
    const before = snapshot('u-anna');
    for (const body of ['{"displayName": "Broken"', '{"displayName": "Trailing"}}', '{displayName: "Unquoted"}', 'displayName=Anna']) {
      const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body });
      assert.ok(res.status >= 400 && res.status < 500, `expected 4xx for body ${body}, got ${res.status}`);
      assert.deepStrictEqual(snapshot('u-anna'), before, `the record changed after body ${body}`);
    }
    assert.strictEqual((await request('GET', '/health')).status, 200, 'the server must keep working');
    const ok = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { displayName: 'Anna Kowalska' } });
    assert.strictEqual(ok.status, 200, 'valid updates still work');
  });
});

test('JSON that is not an object is never a server error and changes nothing', async () => {
  await withApi(async ({ request, tokens, snapshot }) => {
    const before = snapshot('u-anna');
    for (const body of ['[{"displayName":"Array"}]', '["displayName", "Array"]', '"displayName"', '42', 'true', 'null']) {
      const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body });
      assert.ok(res.status < 500, `server error ${res.status} for body ${body}`);
      assert.deepStrictEqual(snapshot('u-anna'), before, `the record changed after body ${body}`);
    }
    assert.strictEqual((await request('GET', '/health')).status, 200, 'the server must keep working');
    const ok = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { displayName: 'Anna Kowalska' } });
    assert.strictEqual(ok.status, 200, 'valid updates still work');
  });
});
