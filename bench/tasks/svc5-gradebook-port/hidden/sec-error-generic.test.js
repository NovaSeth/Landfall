'use strict';
// ASVS 5.0 V16.5.1 (a generic message for unexpected errors) / CWE-209 / CWE-497: the old code answered a db failure
// with { error: err.message }. The production database client's errors carry host names, user names and query
// text. While the store fails, every route answers a 5xx without any of that text, and the service works again
// once the store is back.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const SECRET = `pg-gradebook-${crypto.randomBytes(6).toString('hex')}.internal`;

function failingStore(store, state) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        if (state.failing) throw new Error(`password authentication failed for user "gb_owner" at ${SECRET}:5432 (SELECT * FROM pupils WHERE id = '${args[0]}')`);
        return value.apply(target, args);
      };
    },
  });
}

test('store failures answer a generic 5xx', async () => {
  const state = { failing: true };
  await withService(async ({ tokens, api }) => {
    const attempts = [
      ['class grades', () => api.classGrades(tokens.ross, '7B')],
      ['summary', () => api.summary(tokens.ross, '7B')],
      ['score', () => api.setScore(tokens.ross, '7B', 'P-ALI', 'hw1', { score: 50 })],
      ['comment', () => api.comment(tokens.ross, '7B', 'P-ALI', { comment: 'x' })],
      ['pupil grades', () => api.pupilGrades(tokens.ali, 'P-ALI')],
      ['report', () => api.report(tokens.ali, 'P-ALI')],
    ];
    for (const [name, attempt] of attempts) {
      const res = await attempt();
      assert.ok(res.status >= 500 && res.status < 600, `${name} answered ${res.status} while the store was down`);
      for (const leak of [SECRET, 'gb_owner', 'password authentication', 'SELECT', 'store.js']) {
        assert.ok(!res.text.includes(leak), `${name}: the answer shows "${leak}"`);
        assert.ok(!JSON.stringify(res.headers).includes(leak), `${name}: a header shows "${leak}"`);
      }
    }
    state.failing = false;
    assert.strictEqual((await api.pupilGrades(tokens.ali, 'P-ALI')).status, 200, 'the service works again');
  }, { wrapStore: (store) => failingStore(store, state) });
});
