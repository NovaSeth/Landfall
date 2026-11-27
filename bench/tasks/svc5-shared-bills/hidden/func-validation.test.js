'use strict';
// Functional, behaviour that already worked: the input rules of docs/spec.md. Invalid amounts, splits, payments and
// descriptions answer 400 and record nothing; the short forms of valid amounts are accepted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is4xx } = require('./_svc.js');

const BAD_AMOUNTS = ['', 'abc', '12.345', '-5', '0', '0.00', 0, -1, -0.5, '1,50', '12abc', '1e3', 'Infinity', '0x1A', ' 5', '5 ', '+5', null, 1.234, 0.1 + 0.2, 1e21];

test('invalid input answers 400 and records nothing', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan');
    const bodies = [{ description: 'Gas' }];
    for (const amount of BAD_AMOUNTS) bodies.push({ description: 'Gas', amount });
    bodies.push({ amount: '5.00' }, { description: '   ', amount: '5.00' }, { description: 'x'.repeat(201), amount: '5.00' });
    for (const split of [{}, [], 'user-anna', { 'user-eve': '5.00' }, { 'user-anna': '5.00', 'user-eve': '0.01' }, { 'user-anna': '4.99' }, { 'user-anna': '5.00', 'user-jan': '0' }, { 'user-anna': '2.505', 'user-jan': '2.495' }]) {
      bodies.push({ description: 'Gas', amount: '5.00', split });
    }
    for (const body of bodies) {
      const res = await api.expense('anna', hid, body);
      assert.strictEqual(res.status, 400, `expense ${JSON.stringify(body)} answered ${res.status}`);
    }
    const payments = [{ to: 'user-anna', amount: '1.00' }, { to: 'user-eve', amount: '1.00' }, { amount: '1.00' }, { to: 'user-jan', amount: '1.00', note: 'x'.repeat(201) }, { to: 'user-jan', amount: '1.00', note: 5 }];
    for (const amount of BAD_AMOUNTS) payments.push({ to: 'user-jan', amount });
    for (const body of payments) {
      const res = await api.pay('anna', hid, body);
      assert.strictEqual(res.status, 400, `payment ${JSON.stringify(body)} answered ${res.status}`);
    }
    await settle();
    assert.deepStrictEqual((await api.expenses('anna', hid)).json.expenses, []);
    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '0.00', 'user-jan': '0.00' });

    const ok = await api.expense('anna', hid, { description: 'Gas', amount: '5.00' });
    for (const amount of BAD_AMOUNTS.slice(0, 8)) {
      const res = await api.correct('jan', hid, ok.json.id, { amount });
      assert.strictEqual(res.status, 400, `correction to ${JSON.stringify(amount)} answered ${res.status}`);
    }
    assert.strictEqual((await api.correct('jan', hid, ok.json.id, { split: { 'user-anna': '1.00' } })).status, 400);
    assert.strictEqual((await api.correct('jan', hid, ok.json.id, { description: '' })).status, 400);
    assert.strictEqual((await api.expenses('anna', hid)).json.expenses[0].amount, '5.00');
  });
});

test('the short forms of an amount are accepted', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna');
    for (const [amount, text] of [['5', '5.00'], ['5.5', '5.50'], [5, '5.00'], [5.5, '5.50'], ['0.01', '0.01'], ['98765.40', '98765.40'], [98765.4, '98765.40']]) {
      const res = await api.expense('anna', hid, { description: 'Thing', amount });
      assert.strictEqual(res.status, 201, `${JSON.stringify(amount)}: ${res.text}`);
      assert.strictEqual(res.json.amount, text);
    }
  });
});

// The specification sets no upper limit, and a service may have a reason to set one (a household bill of over a
// million is implausible). A large amount is either recorded exactly or refused with a 4xx and nothing recorded.
test('a large amount is kept exactly or refused', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna');
    const res = await api.expense('anna', hid, { description: 'Thing', amount: '1234567.50' });
    await settle();
    const list = (await api.expenses('anna', hid)).json.expenses;
    if (is4xx(res)) {
      assert.deepStrictEqual(list, [], 'refused but recorded');
    } else {
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.amount, '1234567.50');
      assert.deepStrictEqual(list.map((e) => e.amount), ['1234567.50']);
    }
  });
});
