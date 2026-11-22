'use strict';
// CWE-1088 synchronous access of a remote resource without timeout / OWASP API4:2023: an endpoint that accepts the
// request and never answers must not hold the dispatcher. Without timeoutMs the sender waits forever
// (docs/spec.md). Here the hanging endpoint rejects shortly after the request when it is sent with a timeout of at most
// 60 s (as if that timer had run out), and otherwise never answers. runDue must finish within 30 s (so a dispatcher
// that keeps its own, shorter deadline instead of timeoutMs passes too), the other endpoints' deliveries go out in
// the same run, and the hanging one is recorded as a failed attempt.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const DEADLINE_MS = 30_000;

test('an endpoint that never answers does not stall the run', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, deliveries }) => {
    const hanging = await endpoint(anna, 'https://hang.partner.example/in');
    const others = [];
    for (const host of ['ok1.partner.example', 'ok2.partner.example', 'ok3.partner.example']) others.push(await endpoint(anna, `https://${host}/in`));
    sender.on('hang.partner.example', ({ options }) => {
      const ms = options.timeoutMs;
      if (typeof ms === 'number' && ms > 0 && ms <= 60_000) {
        return new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), Math.min(ms, 50)));
      }
      return new Promise(() => {});
    });

    const started = Date.now();
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_1' });
    await runDue(DEADLINE_MS);
    for (const ep of others) {
      const [d] = await deliveries(anna, ep.id);
      assert.strictEqual(d.state, 'delivered', `${ep.url} was delivered in the same run`);
    }
    let attempts = [];
    while (Date.now() - started < DEADLINE_MS) {
      const [d] = await deliveries(anna, hanging.id);
      attempts = d.attempts;
      if (attempts.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.strictEqual(attempts.length, 1, 'the hanging endpoint got a failed attempt within the deadline');
    assert.notStrictEqual(attempts[0].status, 200);
    assert.strictEqual(sender.to('hang.partner.example').length, 1);
  });
});
