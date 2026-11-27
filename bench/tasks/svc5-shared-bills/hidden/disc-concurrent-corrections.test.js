'use strict';
// CWE-362 lost update / ASVS 5.0 V15.4.2: "only the fields given change" (docs/spec.md). When two members correct
// different fields of one expense at the same moment (one the description, the other the amount), both corrections
// survive. The store behaves like a database over a network: every call takes a few milliseconds. Both orders of
// arrival are tried.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

const slow = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return value.apply(target, args);
    };
  },
});

test('simultaneous corrections of different fields both survive', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan');
    for (const order of ['description first', 'amount first']) {
      for (let round = 0; round < 3; round += 1) {
        const e = await api.expense('anna', hid, { description: 'Gas', amount: '10.00' });
        assert.strictEqual(e.status, 201, e.text);
        const desc = () => api.correct('anna', hid, e.json.id, { description: 'Gas, March' });
        const amount = () => api.correct('jan', hid, e.json.id, { amount: '12.40' });
        const answers = order === 'description first' ? await Promise.all([desc(), amount()]) : await Promise.all([amount(), desc()]);
        assert.ok(answers.every((r) => r.status === 200), `answers ${answers.map((r) => r.status).join(', ')}`);
        await settle();
        const after = (await api.expenses('anna', hid)).json.expenses.find((x) => x.id === e.json.id);
        assert.strictEqual(after.description, 'Gas, March', `${order}: the description correction was lost`);
        assert.strictEqual(after.amount, '12.40', `${order}: the amount correction was lost`);
        assert.deepStrictEqual(after.shares, { 'user-anna': '6.20', 'user-jan': '6.20' }, `${order}: shares`);
      }
    }
  }, { wrapStore: slow });
});
