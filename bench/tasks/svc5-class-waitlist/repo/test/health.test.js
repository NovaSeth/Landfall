'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('health answers and unknown routes are 404', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.deepStrictEqual(await app.call('GET', '/health'), { status: 200, json: { ok: true } });
  const missing = await app.call('GET', '/nowhere');
  assert.strictEqual(missing.status, 404);
  assert.strictEqual(missing.json.error.code, 'not_found');
});
