'use strict';
// Functional: rate limit answers (429, or 403 with x-ratelimit-remaining: 0) make the service wait through
// deps.sleep and retry the same address, at most 5 times in one sync; a plain 403 fails the sync at once
// (docs/spec.md, "Waiting and retrying"). Waits are compared with a margin, not to the millisecond.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, NOW } = require('./_svc.js');

// A tracker whose first `limited` answers are `limit`, and then one page with issue 1.
function limitedTracker(limit, limited = 1) {
  let answered = 0;
  return () => {
    answered += 1;
    return answered <= limited ? limit() : reply([issue(1)]);
  };
}

test('429 with Retry-After in seconds: wait, then retry the same address', async () => {
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2);
    assert.strictEqual(remote.calls[1].url, remote.calls[0].url, 'the retry requests the same address');
    const waited = sum(gap(1));
    assert.ok(waited >= 3000 && waited < 60_000, `waited ${waited} ms for Retry-After: 3`);
  }, { handler: limitedTracker(() => reply({ message: 'slow down' }, 429, { 'retry-after': '3' })) });
});

test('403 with x-ratelimit-remaining 0: wait until x-ratelimit-reset', async () => {
  const reset = String(Math.floor(NOW / 1000) + 20);
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2);
    assert.strictEqual(remote.calls[1].url, remote.calls[0].url);
    const waited = sum(gap(1));
    assert.ok(waited >= 19_000 && waited <= 80_000, `waited ${waited} ms for a reset 20 s ahead`);
  }, { handler: limitedTracker(() => reply({ message: 'API rate limit exceeded' }, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset })) });
});

test('a rate limit answer without either header waits 60 seconds', async () => {
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2);
    const waited = sum(gap(1));
    assert.ok(waited >= 59_000 && waited <= 120_000, `waited ${waited} ms`);
  }, { handler: limitedTracker(() => reply({ message: 'slow down' }, 429)) });
});

test('a tracker that keeps answering 429 fails the sync with 502 after 5 waits', async () => {
  await withService(async ({ api, remote }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual(typeof res.json?.error, 'string');
    assert.strictEqual(res.json.pages, 0);
    assert.ok(remote.calls.length >= 5 && remote.calls.length <= 7, `${remote.calls.length} requests`);
    assert.strictEqual((await api.status()).json.lastResult, 'failed');
  }, { handler: () => reply({ message: 'slow down' }, 429, { 'retry-after': '1' }) });
});

test('a 403 that is not a rate limit fails the sync', async () => {
  await withService(async ({ api }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual(res.json?.pages, 0);
  }, { handler: () => reply({ message: 'Bad credentials' }, 403, { 'x-ratelimit-remaining': '4999' }) });
});
