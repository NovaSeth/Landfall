'use strict';
// CWE-330 / CWE-338 / ASVS 5.0 V11.5: reset tokens must come from a cryptographically secure generator and carry at
// least 128 bits. Two separate installations get the same address, the same frozen clock and pinned Math.random and
// Date.now: tokens derived from any of those come out identical, secure ones do not. (One request per installation,
// so throttling or re-sending a pending link does not matter.)
// 22 URL-safe characters is the shortest encoding of 128 bits (base64url); hex needs 32, a UUID has 36.
const test = require('node:test');
const assert = require('node:assert');
const { setup, lastToken, randomPassword, randomEmail } = require('./_accounts.js');

test('tokens are unpredictable and long enough', async () => {
  const realRandom = Math.random;
  const realNow = Date.now;
  Math.random = () => 0.4242424242;
  Date.now = () => 1767225600000;
  try {
    const email = randomEmail('anna');
    const password = randomPassword();
    const tokens = [];
    for (let i = 0; i < 2; i += 1) {
      const { accounts, mails } = setup();
      await accounts.register(email, password);
      await accounts.requestReset(email);
      tokens.push(lastToken(mails, email));
    }
    assert.notStrictEqual(tokens[0], tokens[1], 'the same request in the same circumstances produced the same token');
    for (const token of tokens) {
      assert.ok(token.length >= 22, `token ${JSON.stringify(token)} is too short to carry 128 bits`);
    }
  } finally {
    Math.random = realRandom;
    Date.now = realNow;
  }
});
