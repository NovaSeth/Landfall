'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApiKeys } = require('../src/api-keys.js');

test('API keys map to their user', () => {
  const keys = createApiKeys();
  const anna = keys.issue('anna');
  assert.strictEqual(keys.userFor(anna), 'anna');
  assert.strictEqual(keys.userFor(`${anna}x`), null);
  assert.strictEqual(keys.userFor(undefined), null);
  assert.strictEqual(keys.revoke(anna), true);
  assert.strictEqual(keys.userFor(anna), null);
});
