'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('health answers without a key and unknown routes are 404', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const health = await app.call('GET', '/health');
  assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  const missing = await app.call('GET', '/nowhere', { key: app.users.olga });
  assert.strictEqual(missing.status, 404);
  assert.strictEqual(missing.json.error.code, 'not_found');
});
