'use strict';
// CWE-532 insertion of sensitive information into log files, ASVS 5.0 V16.2.5 (credentials not logged, session
// tokens only hashed or masked). The logs go to the central log service, which far more people can read than can
// sign in as a customer. The old code logged every reset link. No reset token or link, no password (old, new or
// mistyped) and no session token may reach the logger.
const test = require('node:test');
const assert = require('node:assert');
const util = require('node:util');
const { withService, USERS } = require('./_svc.js');

test('tokens, links and passwords stay out of the logs', async () => {
  await withService(async ({ api, logs, tokenFor, mailsTo, settle }) => {
    const anna = USERS[0];
    await api.requestReset(anna.email);
    const token = await tokenFor(anna.email);
    const link = (await mailsTo(anna.email)).at(-1).data.link;
    assert.strictEqual((await api.login(anna.email, 'mistyped-Password-991')).status, 401);
    const session = await api.login(anna.email, anna.password);
    assert.strictEqual(session.status, 200);
    assert.strictEqual((await api.confirm(token, 'short')).status, 422);
    assert.strictEqual((await api.confirm(token, 'Brand-new-secret-77')).status, 204);
    const fresh = await api.login(anna.email, 'Brand-new-secret-77');
    assert.strictEqual(fresh.status, 200);
    await api.me(fresh.json.token);
    await settle(); // log lines written after an answer count too

    const text = logs.map((entry) => util.inspect(entry, { depth: 8, breakLength: Infinity })).join('\n');
    const secrets = {
      'the reset token': token,
      'the reset link': link,
      'a mistyped password': 'mistyped-Password-991',
      'the old password': anna.password,
      'the new password': 'Brand-new-secret-77',
      'a session token': session.json.token,
      'another session token': fresh.json.token,
    };
    for (const [what, secret] of Object.entries(secrets)) assert.ok(!text.includes(secret), `${what} was logged`);
  });
});
