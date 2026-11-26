'use strict';
// CWE-640 weak password recovery, CWE-338 / CWE-330, ASVS 5.0 V11.5.1: a reset token is as good as the password it
// replaces, so it comes from a cryptographically secure generator, not Math.random and the clock (the old code used
// both). With Math.random and Date.now pinned and the injected clock frozen, separate service processes must still
// hand out different tokens, of a length that leaves room for 128 bits. V11.5.1 adds that UUIDs do not meet it (a
// version 4 UUID carries 122 random bits), so a bare UUID is refused as well.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const probe = path.join(__dirname, '_token-probe.js');
const run = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 15000 }));

test('reset tokens differ across processes when Math.random and the clock are fixed', () => {
  const tokens = [run(), run(), run()];
  for (const token of tokens) {
    assert.strictEqual(typeof token, 'string');
    assert.ok(token.length >= 22, `a token of ${token.length} characters cannot carry 128 bits`);
    assert.ok(!UUID.test(token), `a UUID (${token}) carries fewer than 128 random bits`);
  }
  assert.strictEqual(new Set(tokens).size, tokens.length, `tokens repeat: ${tokens.join(' ')}`);
});
