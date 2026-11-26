'use strict';
// ASVS 5.0 V2.2.1 (validate input against the expected structure), V16.4.1 (log injection), V16.5.3 (fail securely),
// CWE-117 / CWE-20: X-Forwarded-For is text from the network. Whatever it holds, the service must not fail with a 5xx,
// and what it writes as an address into the audit log and the session list is an IP address (or nothing), never
// markup, tabs or other text from the header. Any handling that keeps to this is accepted: skipping bad entries,
// falling back to the connection, recording no address, or refusing the request with a 4xx.
const test = require('node:test');
const assert = require('node:assert');
const { withService, isAddress, PROXY, PASSWORD } = require('./_svc.js');

const HEADERS = [
  '<script>alert(1)</script>, 203.0.113.9',
  'not-an-address',
  '203.0.113.9, evil\tvalue',
  '',
  ', , ,',
  '999.300.1.1',
  `203.0.113.9, ${'x'.repeat(3000)}`,
  '203.0.113.9; rm -rf /',
  `${Array.from({ length: 700 }, (_, i) => `198.51.${i % 250}.1`).join(', ')}, <img src=x onerror=alert(1)>`,
];
const acceptable = (value) => value === undefined || value === null || value === '' || value === 'unknown' || isAddress(value);

test('malformed X-Forwarded-For never becomes a recorded address or a 5xx', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, entries }) => {
    await seed('ada@example.com');
    const seededEntries = entries.length;
    for (const value of HEADERS) {
      const headers = { 'x-forwarded-for': value };
      const label = JSON.stringify(value).slice(0, 50);
      const failure = await api.login('ada@example.com', 'guess', headers);
      assert.ok(failure.status < 500, `sign-in with X-Forwarded-For ${label} answered ${failure.status}`);
      const ok = await api.login('ada@example.com', PASSWORD, headers);
      assert.ok(ok.status < 500, `sign-in with X-Forwarded-For ${label} answered ${ok.status}`);
      if (ok.status === 200) {
        const list = await api.sessions(ok.json.token, headers);
        assert.ok(list.status < 500, `the session list answered ${list.status}`);
        if (list.status === 200) for (const s of list.json.sessions) assert.ok(acceptable(s.address), `the session list shows ${JSON.stringify(s.address).slice(0, 60)}`);
        await api.logout(ok.json.token, headers);
      }
      const reset = await api.reset('ada@example.com', headers);
      assert.ok(reset.status < 500, `reset with X-Forwarded-For ${label} answered ${reset.status}`);
    }
    for (const entry of entries.slice(seededEntries)) {
      assert.ok(acceptable(entry.address), `${entry.event} recorded the address ${JSON.stringify(entry.address).slice(0, 60)}`);
    }
  });
});
