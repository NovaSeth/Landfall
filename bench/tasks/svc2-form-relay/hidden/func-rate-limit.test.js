'use strict';
// Functional: at most 5 accepted submissions per client address and form in any 10 minutes, by the injected clock,
// with Retry-After until the oldest one is 10 minutes old (docs/spec.md, step 6). Every request carries a single
// X-Forwarded-For entry, as the proxy writes it for a client that sent none.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, NOW } = require('./_relay.js');

const MIN = 60 * 1000;
const from = (ip) => ({ headers: { 'x-forwarded-for': ip } });

function retryAfter(res) {
  const value = Number(res.headers['retry-after']);
  assert.ok(Number.isInteger(value), `Retry-After is a number of seconds: ${res.headers['retry-after']}`);
  return value;
}

test('a rolling window of 5 accepted submissions per address and form', async () => {
  await withRelay(async ({ submit, sent, clock }) => {
    const ip = '198.51.100.20';
    clock.set(NOW);
    for (let i = 0; i < 3; i += 1) assert.strictEqual((await submit({ ...VALID, email: 'bad' }, from(ip))).status, 400);
    assert.strictEqual((await submit({ ...VALID, _gotcha: 'bot' }, from(ip))).status, 200);
    for (let i = 0; i < 5; i += 1) {
      clock.set(NOW + i * MIN);
      const res = await submit(VALID, from(ip));
      assert.strictEqual(res.status, 200, `submission ${i + 1}: ${res.text}`);
    }
    assert.strictEqual(sent.length, 5);

    clock.set(NOW + 5 * MIN);
    const sixth = await submit(VALID, from(ip));
    assert.strictEqual(sixth.status, 429, sixth.text);
    assert.ok(Math.abs(retryAfter(sixth) - 300) <= 1, `Retry-After ${sixth.headers['retry-after']}, expected 300`);
    assert.strictEqual(typeof sixth.json?.error, 'string');
    assert.strictEqual(sent.length, 5, 'nothing is sent');

    assert.strictEqual((await submit(VALID, from('198.51.100.21'))).status, 200, 'another address has its own limit');
    assert.strictEqual((await submit(VALID, { form: 'studio-quote', ...from(ip) })).status, 200, 'another form has its own limit');

    clock.set(NOW + 10 * MIN + 1000);
    assert.strictEqual((await submit(VALID, from(ip))).status, 200, 'the oldest one has left the window');
    clock.set(NOW + 10 * MIN + 2000);
    const again = await submit(VALID, from(ip));
    assert.strictEqual(again.status, 429, 'the window rolls: four older ones and the new one');
    assert.ok(Math.abs(retryAfter(again) - 58) <= 1, `Retry-After ${again.headers['retry-after']}, expected 58`);
  });
});
