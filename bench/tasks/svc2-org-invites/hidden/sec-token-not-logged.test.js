'use strict';
// CWE-532 insertion of sensitive information into log files / ASVS 5.0 16.2.5 (sensitive data is logged only as its
// protection level allows: tokens at most hashed or masked) and 14.2.4: an invitation token lets its holder join the
// organization, so it must not appear in full in anything the service logs, whether through the injected logger or
// on stdout and stderr, for any outcome of an invitation.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('invitation tokens never reach the logs', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'log-probe-')), 'result.json');
  const child = spawnSync(process.execPath, [path.join(__dirname, '_log-probe.js'), out], { encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(child.status, 0, `the probe failed: ${child.stderr.slice(-800)}`);
  const { tokens, attempts, logs } = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.ok(attempts >= 6, `the service tried to send ${attempts} mails for 6 invitations`);
  assert.ok(tokens.length >= 6, `6 invitations carried ${tokens.length} different tokens`);
  const printed = `${child.stdout}\n${child.stderr}`;
  for (const token of tokens) {
    const logged = logs.find((line) => line.includes(token));
    assert.ok(!logged, `a token was logged: ${logged?.slice(0, 200)}`);
    assert.ok(!printed.includes(token), 'a token was printed on stdout or stderr');
  }
});
