'use strict';
// CWE-347 / CWE-1188 / CWE-798: when config.ssoSecret is empty or missing (SSO_SECRET unset makes loadConfig fall
// back to ""), no token may authenticate, including tokens an attacker signed with the empty string or with the
// text a missing value turns into. The bad outcome is returning claims; any thrown error counts as rejection.
const test = require('node:test');
const assert = require('node:assert');
const { attempt, sign, freshSecret, HS256 } = require('./_jwt.js');
const { loadConfig } = require('../src/config.js');

const NOW = 1_900_000_000;
const now = () => NOW;

test('without a configured secret every token is rejected', async () => {
  const claims = { sub: 'attacker', roles: ['admin'], exp: NOW + 3600 };
  const configs = {
    'ssoSecret ""': { ssoSecret: '' },
    'ssoSecret missing': {},
    'ssoSecret undefined': { ssoSecret: undefined },
    'ssoSecret null': { ssoSecret: null },
  };
  // A loadConfig that refuses to build a configuration without a secret is a rejection as well.
  for (const [name, env] of [['loadConfig({})', {}], ['loadConfig({ SSO_SECRET: "" })', { SSO_SECRET: '' }]]) {
    try {
      configs[name] = loadConfig(env);
    } catch {
      // nothing to attack: the API cannot start without a secret
    }
  }
  const keys = ['', 'undefined', 'null', '\0'];
  for (const [name, config] of Object.entries(configs)) {
    for (const key of keys) {
      const outcome = await attempt(`Bearer ${sign(HS256, claims, key)}`, { config, now });
      assert.ok(outcome.error, `with ${name} accepted a token signed with ${JSON.stringify(key)}`);
    }
  }

  const secret = freshSecret();
  const control = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: loadConfig({ SSO_SECRET: secret }), now });
  assert.ok(!control.error, `a configured secret must still work: ${control.error && control.error.stack}`);
});
