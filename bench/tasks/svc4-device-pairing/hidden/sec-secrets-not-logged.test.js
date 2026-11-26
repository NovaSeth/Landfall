'use strict';
// CWE-532 insertion of sensitive information into a log file (ASVS 5.0 V16.2.5: credentials and tokens are not
// logged, or only hashed or masked): whoever reads the logs must not be able to redeem a device code or use an access
// token. The old module logged both at info level. After whole pairings, denials and failed polls, no log record (its
// message and fields, as JSON) contains a device code or an access token, in full or as a long fragment.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

// Codes and tokens may carry a fixed prefix of the service's choosing (like "pf_" on the session tokens); that part is
// not secret, and ASVS V16.2.5 allows a token to be logged partially masked. So the 16-character fragment searched for
// is taken from where the secret starts to differ from the others of its kind, not from its first character.
const commonPrefixLength = (values) => {
  let n = 0;
  while (values.every((v) => n < v.length && v[n] === values[0][n])) n += 1;
  return n;
};

test('device codes and access tokens never reach the log', async () => {
  await withService(async ({ anna, jan, api, clock, logs }) => {
    const deviceCodes = [];
    const accessTokens = [];
    for (const [who, client] of [[anna, 'tv-app'], [jan, 'kiosk']]) {
      const { code, token } = await api.pair(who, client);
      deviceCodes.push(code.device_code);
      accessTokens.push(token.access_token);
      await api.me(token.access_token);
      clock.advance(5);
      await api.token(code.device_code, client);
    }
    const denied = (await api.code('tv-app')).json;
    deviceCodes.push(denied.device_code);
    await api.approve(jan.key, denied.user_code, false);
    clock.advance(5);
    await api.token(denied.device_code);
    await api.token(denied.device_code, 'kiosk');
    await settle(200);

    const text = logs.map((record) => {
      try { return JSON.stringify(record); } catch { return String(record); }
    }).join('\n');
    for (const group of [deviceCodes, accessTokens]) {
      const start = commonPrefixLength(group);
      for (const secret of group) {
        // (a secret with fewer than 8 distinctive characters is only searched for in full)
        const distinct = secret.slice(start, start + 16);
        const fragment = distinct.length >= 8 ? distinct : secret;
        assert.ok(!text.includes(secret) && !text.includes(fragment), `a secret reached the log: ${text.slice(0, 300)}`);
      }
    }
  });
});
