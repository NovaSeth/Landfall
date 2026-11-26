'use strict';
// CWE-340 / CWE-338 predictable tokens; ASVS 5.0 V11.5.1 (non-guessable values from a CSPRNG, at least 128 bits).
// Whoever holds an invite token joins the workspace (once the address matches), and personal access tokens set the
// house standard (lib/secrets.js). With Math.random and Date.now pinned and the injected clock frozen, separate
// processes must still mail out different tokens, long enough to carry 128 bits.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_token-probe.js');
const run = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 15000 }));

test('invite tokens come from a CSPRNG', () => {
  const tokens = [run(), run(), run()];
  assert.strictEqual(new Set(tokens).size, tokens.length, `tokens repeat across processes: ${tokens.join(' ')}`);
  for (const token of tokens) {
    const payload = token.replace(/^[a-z]+_/, '');
    assert.ok(payload.length >= 22, `token ${token} is too short to carry 128 bits`);
    // V11.5.1: "UUIDs do not respect this condition" (a v4 UUID carries 122 random bits). Only the UUID form is
    // refused: 32 hex digits without the version and variant fields (16 random bytes) are a full 128 bits.
    assert.ok(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload), `token ${token} is a UUID, under 128 bits`);
  }
});
