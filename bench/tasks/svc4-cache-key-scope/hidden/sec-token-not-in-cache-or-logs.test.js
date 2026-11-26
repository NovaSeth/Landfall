'use strict';
// ASVS 5.0 V16.2.5 (session tokens are not logged, or only hashed or masked) and V14.2.2 / CWE-532: when the cache
// key has to tell members apart, the portal token must not become part of the key or of the log lines about the
// cache. Neither the cache keys, nor the cached values, nor anything logged may contain a member's token.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('tokens stay out of the cache and the logs', async () => {
  await withService(async ({ api, members, cache, logs }) => {
    for (const path of ['/timetable', '/classes/c-mon-lane', '/classes/c-tue-tech?lang=de', '/dashboard']) {
      for (const token of [members.ania, members.ben]) assert.strictEqual((await api.get(path, token)).status, 200);
    }
    assert.strictEqual((await api.book(members.ania, 'c-mon-lane')).status, 201);
    const secrets = [members.ania, members.ben, members.ania.slice(3), members.ben.slice(3)];
    const keys = JSON.stringify(cache.keys());
    const values = JSON.stringify(cache.values());
    const logged = JSON.stringify(logs);
    for (const secret of secrets) {
      assert.ok(!keys.includes(secret), 'a token is part of a cache key');
      assert.ok(!values.includes(secret), 'a token is stored in the cache');
      assert.ok(!logged.includes(secret), 'a token was logged');
    }
  });
});
