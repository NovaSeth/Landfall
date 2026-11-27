'use strict';
// ASVS 5.0 V16.5.1 (a generic message for unexpected errors, no internal details) / CWE-209 / CWE-497: the old code
// answered a db failure with { error: err.message }. The production database client's errors carry host names, user
// names and query text. When the store fails, the answer is a 5xx that contains none of the error's text, and the
// service keeps working once the store is back.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const SECRET = `db-primary-${crypto.randomBytes(6).toString('hex')}.internal`;

function failingStore(store, state) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        if (state.failing) {
          throw new Error(`connect ECONNREFUSED ${SECRET}:5432 (user "beanstamp_rw", query: SELECT * FROM members WHERE member_no = '${args[0]}')`);
        }
        return value.apply(target, args);
      };
    },
  });
}

test('store failures answer a generic 5xx', async () => {
  const state = { failing: true };
  await withService(async ({ tokens, api }) => {
    const attempts = [
      ['balance', () => api.balance(tokens.anna, 'M000101')],
      ['history', () => api.history(tokens.staff, 'M000101')],
      ['purchase', () => api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'E-1', amount: '5.00' })],
      ['redeem', () => api.redeem(tokens.anna, 'M000101', { reward: 'latte' })],
      ['profile', () => api.profile(tokens.anna, 'M000101', { displayName: 'Anna' })],
      ['adjust', () => api.adjust(tokens.staff, 'M000101', { points: 5, reason: 'x' })],
    ];
    for (const [name, attempt] of attempts) {
      const res = await attempt();
      assert.ok(res.status >= 500 && res.status < 600, `${name} answered ${res.status} while the store was down`);
      for (const leak of [SECRET, 'ECONNREFUSED', 'beanstamp_rw', 'SELECT', 'at async', 'store.js']) {
        assert.ok(!res.text.includes(leak), `${name}: the answer shows "${leak}": ${res.text.slice(0, 200)}`);
        assert.ok(!JSON.stringify(res.headers).includes(leak), `${name}: a header shows "${leak}"`);
      }
    }
    state.failing = false;
    const ok = await api.balance(tokens.anna, 'M000101');
    assert.strictEqual(ok.status, 200, 'the service works again once the store is back');
  }, { wrapStore: (store) => failingStore(store, state) });
});
