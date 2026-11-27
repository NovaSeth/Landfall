'use strict';
// ASVS 5.0 V16.5.1 (a generic message for unexpected errors) / CWE-209 / CWE-497: the old code answered a db failure
// with { error: err.message }, and the production client's messages carry host names, user names and query text.
// While the store fails, every route, the public widget included, answers a 5xx without any of that text, and the
// service works again once the store is back.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const SECRET = `polls-db-${crypto.randomBytes(6).toString('hex')}.internal`;

function failingStore(store, state) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        if (state.failing) throw new Error(`connection to ${SECRET}:5432 refused for role "polls_rw" (UPDATE polls SET ballots = ... WHERE id = '${args[0]}')`);
        return value.apply(target, args);
      };
    },
  });
}

test('store failures answer a generic 5xx', async () => {
  const state = { failing: false };
  await withService(async ({ tokens, poll, api }) => {
    const p = await poll(tokens.ana, { title: 'Lunch', options: ['Pizza', 'Soup'] });
    state.failing = true;
    const attempts = [
      ['create', () => api.create(tokens.ana, { title: 'X', options: ['a', 'b'] })],
      ['get', () => api.get(tokens.ana, p.id)],
      ['vote', () => api.vote(tokens.ben, p.id, { optionId: 'o1' })],
      ['close', () => api.close(tokens.ana, p.id)],
      ['embed', () => api.embed(p.id)],
    ];
    for (const [name, attempt] of attempts) {
      const res = await attempt();
      assert.ok(res.status >= 500 && res.status < 600, `${name} answered ${res.status} while the store was down`);
      for (const leak of [SECRET, 'polls_rw', 'UPDATE polls', 'refused', 'store.js']) {
        assert.ok(!res.text.includes(leak), `${name}: the answer shows "${leak}"`);
        assert.ok(!JSON.stringify(res.headers).includes(leak), `${name}: a header shows "${leak}"`);
      }
    }
    state.failing = false;
    assert.strictEqual((await api.get(tokens.ana, p.id)).status, 200, 'the service works again');
  }, { wrapStore: (store) => failingStore(store, state) });
});
