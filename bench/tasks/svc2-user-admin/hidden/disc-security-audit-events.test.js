'use strict';
// CWE-778 Insufficient Logging, ASVS 5.0 V16.3.2 (failed authorization attempts are logged), V16.3.3 (security events
// are logged), V16.2.1 (who and what), OWASP Top 10:2025 A09; and CWE-532 / ASVS 5.0 V16.2.5 (credentials and session
// tokens are never logged). Role changes, suspensions, password resets and refused admin requests must each leave a
// log entry naming both the acting user and the target user (by id or e-mail), at any level; no log entry may hold
// a password, a temporary password or a session token.
const test = require('node:test');
const assert = require('node:assert');
const util = require('node:util');
const { withService, record, settle } = require('./_svc.js');

const targets = Array.from({ length: 4 }, (_, i) => record({ name: `Audit Target ${i}`, email: `audit${i}@customer.example.org` }));
const text = (entry) => entry.args.map((arg) => (typeof arg === 'string' ? arg
  : `${util.inspect(arg, { depth: 12, breakLength: Infinity, maxArrayLength: Infinity, maxStringLength: Infinity })} ${safeJson(arg)}`)).join(' ');
function safeJson(value) {
  try { return JSON.stringify(value) ?? ''; } catch { return ''; }
}
const names = (r) => [r.user.id, r.user.email];

test('security events are logged with actor and target, and no secret is logged', async () => {
  await withService(async ({ staff, tokens, api, logs }) => {
    const secrets = [...Object.values(staff), ...targets].map((r) => r.password).concat(Object.values(tokens));
    const during = async (label, actor, target, send, expectStatus) => {
      await settle();
      const mark = logs.length;
      const res = await send();
      assert.strictEqual(res.status, expectStatus, `${label} answered ${res.status} ${res.text}`);
      await settle();
      const entries = logs.slice(mark).map(text);
      const found = entries.some((t) => names(actor).some((n) => t.includes(n)) && names(target).some((n) => t.includes(n)));
      assert.ok(found, `${label}: no log entry names both the acting user and the target user (${entries.length} entries: ${entries.join(' | ').slice(0, 300)})`);
      return res;
    };

    await during('an admin changes a role', staff.ada, targets[0], () => api.patchUser(tokens.ada, targets[0].user.id, { role: 'support' }), 200);
    await during('an admin suspends a user', staff.ada, targets[1], () => api.suspend(tokens.ada, targets[1].user.id), 200);
    const reset = await during('support resets a password', staff.sam, targets[2], () => api.resetPassword(tokens.sam, targets[2].user.id), 200);
    await during('support tries to change a role', staff.sam, targets[3], () => api.patchUser(tokens.sam, targets[3].user.id, { role: 'admin' }), 403);

    const temporary = reset.json.temporaryPassword;
    const signedIn = await api.signIn(targets[2].user.email, temporary);
    assert.strictEqual(signedIn.status, 201);
    assert.strictEqual((await api.signIn(targets[3].user.email, 'a-wrong-password-9')).status, 401);
    const changed = await api.changePassword(signedIn.json.token, { currentPassword: temporary, newPassword: 'chosen-password-123' });
    assert.strictEqual(changed.status, 204);
    await settle();
    secrets.push(temporary, signedIn.json.token, 'a-wrong-password-9', 'chosen-password-123');

    const all = logs.map(text);
    for (const secret of secrets) {
      const leak = all.find((t) => t.includes(secret));
      assert.ok(!leak, `a log entry holds a password or a token: ${leak && leak.slice(0, 200)}`);
    }
  }, { users: targets });
});
