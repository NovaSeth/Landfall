'use strict';
// ASVS 5.0 V15.3.4 and V4.1.3 / CWE-348 / OWASP API4:2023: the proxy appends the client's address to
// X-Forwarded-For (docs/spec.md), so only the last entry is trustworthy; whatever comes before it was sent by the
// client. A client that puts a new fake address in front on every request is still one client: of 12 valid
// submissions at most 5 are accepted. Some requests send the header twice (the client's line, then the proxy's).
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID } = require('./_relay.js');

const PROXY_SEEN = '198.51.100.7';

test('addresses a client prepends to X-Forwarded-For do not change its identity', async () => {
  await withRelay(async ({ submit, sent }) => {
    const statuses = [];
    for (let n = 1; n <= 12; n += 1) {
      const spoofed = `203.0.113.${n}`;
      const header = n % 3 === 0 ? [spoofed, PROXY_SEEN] : n % 2 ? `${spoofed}, ${PROXY_SEEN}` : `${spoofed}, 10.${n}.0.1, ${PROXY_SEEN}`;
      const res = await submit({ ...VALID, message: `attempt ${n}` }, { headers: { 'x-forwarded-for': header } });
      statuses.push(res.status);
      assert.ok(res.status === 200 || res.status === 429, `attempt ${n} answered ${res.status} ${res.text.slice(0, 200)}`);
    }
    assert.deepStrictEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200], `the first five are accepted: ${statuses}`);
    assert.ok(sent.length <= 5, `${sent.length} of 12 submissions from one client were sent (statuses ${statuses})`);
  });
});
