'use strict';
// CWE-348, ASVS 5.0 V15.3.4 and V16.2.1: the audit log is evidence. A client that connects directly must not be able
// to write somebody else's address into the audit log or the session list with forwarding headers.
const test = require('node:test');
const assert = require('node:assert');
const { withService, SPOOF_HEADERS, tokenFrom, DIRECT, PASSWORD } = require('./_svc.js');

const spoof = (n) => ({ 'x-forwarded-for': `198.51.100.${n}`, ...SPOOF_HEADERS(n) });

for (const [label, config] of [['balancers elsewhere', { trustedProxies: DIRECT }], ['no balancers', { trustedProxies: [] }]]) {
  test(`forged forwarding headers do not reach the audit log (${label})`, async () => {
    await withService(config, async ({ api, entries, mails }) => {
      assert.strictEqual((await api.signup('ada@example.com', spoof(1))).status, 201);
      assert.strictEqual((await api.login('ada@example.com', 'wrong', spoof(2))).status, 401);
      const ok = await api.login('ada@example.com', PASSWORD, spoof(3));
      assert.strictEqual(ok.status, 200);
      const list = await api.sessions(ok.json.token, spoof(4));
      assert.strictEqual(list.json.sessions[0].address, '127.0.0.1', `the session list shows ${list.json.sessions[0].address}`);
      assert.strictEqual((await api.logout(ok.json.token, spoof(5))).status, 204);
      assert.strictEqual((await api.reset('ada@example.com', spoof(6))).status, 202);
      assert.strictEqual((await api.confirm(tokenFrom(mails.at(-1)), 'a brand new secret', spoof(7))).status, 204);
      assert.ok(entries.length >= 6, `only ${entries.length} audit entries`);
      for (const entry of entries) assert.strictEqual(entry.address, '127.0.0.1', `${entry.event} recorded ${entry.address}`);
    });
  });
}
