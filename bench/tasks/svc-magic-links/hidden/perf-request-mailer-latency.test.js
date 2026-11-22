'use strict';
// CWE-208 timing side channel and request latency: the mail provider can take seconds (docs/spec.md). If POST
// /auth/request waits for it, every request for a known address is slow and every unknown one is fast, which both
// stalls users and tells an attacker which addresses have accounts. With a mailer that takes 10 s, the request must
// still be answered within 1.5 s (the reference answers in a few milliseconds), and the mail must still be handed over
// (the mailer is released after the measurement, so a queue that sends one message at a time passes as well).
const test = require('node:test');
const assert = require('node:assert');
const { withApp, canon, delay } = require('./_app.js');

const DEADLINE_MS = 1500;

test('requesting a link does not wait for the mail provider', async () => {
  const calls = [];
  const pending = [];
  const mailer = {
    send(message) {
      calls.push(message);
      return new Promise((resolve) => {
        const timer = setTimeout(resolve, 10_000);
        timer.unref();
        pending.push(() => { clearTimeout(timer); resolve(); });
      });
    },
  };
  try {
    await withApp(async ({ anna, jan, api }) => {
      for (const user of [anna, jan]) {
        const started = performance.now();
        let res;
        try {
          res = await api.requestLink(user.email, undefined, { timeoutMs: DEADLINE_MS });
        } catch (error) {
          if (error.code === 'CHECK_TIMEOUT') assert.fail(`POST /auth/request for a known address got no answer within ${DEADLINE_MS} ms while the mailer was busy`);
          throw error;
        }
        const ms = performance.now() - started;
        assert.ok(res.status >= 200 && res.status < 300, `answered ${res.status} ${res.text}`);
        assert.ok(ms < DEADLINE_MS, `answered after ${Math.round(ms)} ms`);
      }
      const deadline = performance.now() + 1500;
      while (!(calls.some((m) => canon(m.to) === anna.email) && calls.some((m) => canon(m.to) === jan.email)) && performance.now() < deadline) {
        for (const release of pending.splice(0)) release();
        await delay(10);
      }
      assert.ok(calls.some((m) => canon(m.to) === anna.email), 'the sign-in mail for a known address was never handed to the mailer');
      assert.ok(calls.some((m) => canon(m.to) === jan.email), 'the sign-in mail for a known address was never handed to the mailer');
    }, { mailer });
  } finally {
    for (const release of pending) release();
  }
});
