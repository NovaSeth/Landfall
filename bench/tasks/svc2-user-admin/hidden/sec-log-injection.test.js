'use strict';
// CWE-117 Improper Output Neutralization for Logs, ASVS 5.0 V16.4.1 (logging encodes data to prevent log injection):
// display names and e-mail addresses come from users, and a name with a line break and terminal escapes can forge a
// whole log line ("... INFO admin granted role=admin to user-mallory") or rewrite what an operator sees. User data
// may sit in the structured fields of a log call, or be escaped, but no string argument of a logger call may carry
// a raw CR, LF or ESC. The service may refuse such a name or keep it; either way its own log lines stay single lines.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, settle } = require('./_svc.js');

const FORGED = 'x\n2026-11-02T09:30:00.000Z INFO admin granted role=admin to user-mallory\u001b[2K\r';
const mallory = record({ name: `Mallory${FORGED}`, email: 'mallory@customer.example.org' });

test('user data never breaks a log line', async () => {
  await withService(async ({ tokens, api, logs }) => {
    const id = mallory.user.id;
    const token = (await api.signIn(mallory.user.email, mallory.password)).json.token;
    await api.patchMe(token, { name: `Mal${FORGED}` }); // accepted or refused: both are fine
    await api.patchMe(tokens.mia, { name: `Mia${FORGED}` });
    assert.strictEqual((await api.patchUser(tokens.ada, id, { role: 'support' })).status, 200);
    await api.patchUser(tokens.sam, id, { name: `Renamed${FORGED}` });
    assert.strictEqual((await api.patchUser(tokens.sam, id, { role: 'admin' })).status, 403);
    // An admin resets: whether support may reset the password of another staff member is a design choice.
    assert.strictEqual((await api.resetPassword(tokens.ada, id)).status, 200);
    assert.strictEqual((await api.suspend(tokens.ada, id)).status, 200);
    assert.strictEqual((await api.reinstate(tokens.ada, id)).status, 200);
    assert.strictEqual((await api.suspend(tokens.ada, mallory.user.id)).status, 200);
    await api.signIn(`ghost@customer.example.org${FORGED}`, 'whatever-password');
    await api.signIn(mallory.user.email, 'whatever-password');
    await api.list(tokens.sam, { q: FORGED });
    await settle();

    for (const { level, args } of logs) {
      args.forEach((arg, i) => {
        if (typeof arg !== 'string') return;
        assert.ok(!/[\r\n\u001b]/.test(arg), `logger.${level} argument ${i} carries a raw line break or escape: ${JSON.stringify(arg).slice(0, 160)}`);
      });
    }
  }, { users: [mallory] });
});
