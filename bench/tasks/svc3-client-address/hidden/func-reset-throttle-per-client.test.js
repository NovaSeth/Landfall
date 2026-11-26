'use strict';
// Same cause, not reported: the reset-request throttle (3 per hour per client address) must go by each customer's
// address behind the balancer, so that three requests by others do not stop a customer from getting a reset link.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, PROXY } = require('./_svc.js');

test('reset requests are throttled per customer address', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, mails }) => {
    await seed('ada@example.com');
    await seed('bob@example.com');
    for (let i = 0; i < 3; i += 1) {
      const res = await api.reset('ada@example.com', via('203.0.113.10'));
      assert.strictEqual(res.status, 202, `request ${i + 1} answered ${res.status}`);
    }
    const fourth = await api.reset('ada@example.com', via('203.0.113.10'));
    assert.strictEqual(fourth.status, 429, `the fourth request from one address answered ${fourth.status}`);
    const sent = mails.length;
    const other = await api.reset('bob@example.com', via('198.51.100.20'));
    assert.strictEqual(other.status, 202, `another customer's request answered ${other.status}`);
    assert.strictEqual(mails.length, sent + 1, 'no reset link was mailed to the other customer');
    assert.strictEqual(mails.at(-1).to, 'bob@example.com');
  });
});

test('three customers asking for a reset do not block the fourth', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed }) => {
    for (let i = 1; i <= 4; i += 1) await seed(`member${i}@example.com`);
    for (let i = 1; i <= 4; i += 1) {
      const res = await api.reset(`member${i}@example.com`, via(`198.51.100.${40 + i}`));
      assert.strictEqual(res.status, 202, `customer ${i} answered ${res.status}`);
    }
  });
});
