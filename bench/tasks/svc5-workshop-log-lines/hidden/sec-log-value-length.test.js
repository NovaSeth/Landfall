'use strict';
// CWE-779 Logging of Excessive Data / CWE-400 / OWASP Logging Cheat Sheet ("limit the size of the user input value
// used to create the log message"): anyone can call a staff route without a token, and the failed attempt logs the
// path. A path of 15,000 characters must still be logged as a failed sign-in, but its line stays bounded (at most
// 9,000 characters here, so any cap up to about 8 KiB passes).
const test = require('node:test');
const assert = require('node:assert');
const { withShop, readLog } = require('./_shop.js');

test('a huge path does not make a huge log line', async () => {
  await withShop(async ({ request, logText }) => {
    for (const path of [`/jobs/${'a'.repeat(15000)}`, `/admin/${'b'.repeat(15000)}`, `/jobs/${'%22'.repeat(4500)}`]) {
      const res = await request('GET', path);
      assert.strictEqual(res.status, 401, `GET ${path.slice(0, 20)}... answered ${res.status}`);
    }
    const entries = readLog(await logText(3));
    assert.strictEqual(entries.length, 3, 'every failed attempt is logged');
    for (const entry of entries) {
      assert.strictEqual(entry.get('event'), 'auth.failed');
      assert.ok(entry.line.length <= 9000, `a line of ${entry.line.length} characters`);
    }
  });
});
