'use strict';
// RFC 9110 section 10.2.3: Retry-After is either delay-seconds or an HTTP-date; RFC 6585 section 4 (429 Too Many
// Requests); CWE-20 improper input validation. A service that reads Retry-After with parseInt waits NaN (no time
// at all) for a date, and retries a rate-limited tracker at once.
// (a) Retry-After is the HTTP-date 120 s after the clock: the waits before the retry add up to at least 119 s.
// (b) Retry-After is not a usable value, and x-ratelimit-reset says 30 s: the value is ignored like a missing one,
//     so the waits add up to at least 29 s, and every wait is a finite number of at least 0.
// (c) Retry-After is an HTTP-date in the past: the service retries and the sync completes.
// The clock moves only when the service sleeps, so a service that sleeps in steps until the time has come passes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, NOW } = require('./_svc.js');

function limitedOnce(headers) {
  let answered = 0;
  return () => {
    answered += 1;
    return answered === 1 ? reply({ message: 'slow down' }, 429, headers) : reply([issue(1)]);
  };
}

test('(a) Retry-After as an HTTP-date', async () => {
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2, 'one retry');
    const waits = gap(1);
    assert.ok(waits.every(Number.isFinite), `waits ${JSON.stringify(waits)}`);
    assert.ok(sum(waits) >= 119_000, `waited ${sum(waits)} ms for a Retry-After date 120 s ahead`);
  }, { handler: limitedOnce({ 'retry-after': new Date(NOW + 120_000).toUTCString() }) });
});

test('(b) an unusable Retry-After falls back to x-ratelimit-reset', async () => {
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2, 'one retry');
    const waits = gap(1);
    assert.ok(waits.length > 0 && waits.every((ms) => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0), `waits ${JSON.stringify(waits)}`);
    assert.ok(sum(waits) >= 29_000, `waited ${sum(waits)} ms for a reset 30 s ahead`);
  }, { handler: limitedOnce({ 'retry-after': 'soon', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(NOW / 1000) + 30) }) });
});

test('(c) Retry-After as an HTTP-date in the past', async () => {
  await withService(async ({ api, remote }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 2, 'one retry');
  }, { handler: limitedOnce({ 'retry-after': new Date(NOW - 60_000).toUTCString() }) });
});
