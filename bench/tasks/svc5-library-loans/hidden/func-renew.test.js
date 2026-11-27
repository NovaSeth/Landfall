'use strict';
// Functional: renewal adds 14 days to the current due day (not to today), at most twice, never when overdue.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const err = (res) => [res.status, res.json && res.json.error];

test('renewals count from the due day and stop at two', async () => {
  await withService(async ({ anna, as, advance }) => {
    const id = (await as(anna).checkout('B1001')).json.id; // due 2026-03-23
    advance(3);
    const first = await as(anna).renew(id);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.due_dt, '2026-04-06');
    assert.strictEqual(first.json.renewals, 1);
    assert.strictEqual(first.json.loanedOn, '2026-03-02');
    assert.strictEqual(first.json.fine, null);
    const second = await as(anna).renew(id);
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.due_dt, '2026-04-20');
    assert.strictEqual(second.json.renewals, 2);
    assert.deepStrictEqual(err(await as(anna).renew(id)), [422, 'RENEW_LIMIT']);
    const loan = await as(anna).get(id);
    assert.strictEqual(loan.json.due_dt, '2026-04-20');
    assert.strictEqual(loan.json.renewals, 2);
  });
});

test('renewing on the due day works; the day after is OVERDUE', async () => {
  await withService(async ({ anna, as, advance }) => {
    const a = (await as(anna).checkout('B1001')).json.id;
    const b = (await as(anna).checkout('B1002')).json.id;
    advance(21); // 2026-03-23, the due day
    const onTime = await as(anna).renew(a);
    assert.strictEqual(onTime.status, 200, onTime.text);
    assert.strictEqual(onTime.json.due_dt, '2026-04-06');
    advance(1);
    assert.deepStrictEqual(err(await as(anna).renew(b)), [422, 'OVERDUE']);
    assert.strictEqual((await as(anna).get(b)).json.due_dt, '2026-03-23');
  });
});

test('overdue is reported before the renewal limit; returned loans and unknown ids', async () => {
  await withService(async ({ anna, as, advance }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    await as(anna).renew(id);
    await as(anna).renew(id); // due 2026-04-20
    advance(60);
    assert.deepStrictEqual(err(await as(anna).renew(id)), [422, 'OVERDUE']);
    await as(anna).giveBack(id);
    assert.deepStrictEqual(err(await as(anna).renew(id)), [409, 'ALREADY_RETURNED']);
    assert.deepStrictEqual(err(await as(anna).renew(999)), [404, 'NO_SUCH_LOAN']);
  });
});
