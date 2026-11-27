'use strict';
// Functional (docs/spec.md, Errors, Amounts, IBANs, Bank days, Daily limit; the ticket's field list): validation
// names the first invalid field as param; a single transfer above the daily limit is 422; a closed account is 409;
// nothing is created.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody } = require('./_svc.js');

const CASES = [
  [{ amount: '1e3' }, 'amount'],
  [{ amount: '-5.00' }, 'amount'],
  [{ amount: '0.001' }, 'amount'],
  [{ amount: 1500 }, 'amount'],
  [{ amount: ' 15.00' }, 'amount'],
  [{ amount: '0.00' }, 'amount'],
  [{ currency: 'EUR' }, 'currency'],
  [{ creditorName: '' }, 'creditorName'],
  [{ creditorName: 'x'.repeat(71) }, 'creditorName'],
  [{ creditorIban: 'DE89370400440532013001' }, 'creditorIban'],
  [{ creditorIban: 'PL61109010140000071219812874' }, 'creditorIban'],
  [{ reference: 'r'.repeat(141) }, 'reference'],
  [{ dayOfMonth: 0 }, 'dayOfMonth'],
  [{ dayOfMonth: 32 }, 'dayOfMonth'],
  [{ dayOfMonth: 1.5 }, 'dayOfMonth'],
  [{ dayOfMonth: '5' }, 'dayOfMonth'],
  [{ startDate: '2026-11-01' }, 'startDate'],
  [{ startDate: '2026-02-30' }, 'startDate'],
  [{ startDate: undefined }, 'startDate'],
  [{ endDate: '2026-11-04' }, 'endDate'],
  [{ endDate: '2027-13-01' }, 'endDate'],
  [{ amount: 'lots', dayOfMonth: 99, startDate: 'soon' }, 'amount'],
  [{ currency: 'EUR', creditorIban: 'nope' }, 'currency'],
];

test('the first invalid field is reported', async () => {
  await withService(async ({ users, create, call, request, coreUpdate }) => {
    for (const [overrides, param] of CASES) {
      const body = soBody(overrides);
      const res = await create(users.ewa, 'acc-joint', body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(overrides)} answered ${res.status}`);
      assert.strictEqual(res.json && res.json.error && res.json.error.type, 'invalid_request');
      assert.strictEqual(res.json.error.param, param, `${JSON.stringify(overrides)}: ${res.text}`);
      assert.strictEqual(typeof res.json.error.message, 'string');
    }
    const malformed = await request('POST', '/accounts/acc-joint/standing-orders', { token: users.ewa.token, body: '[1,2]', headers: { 'content-type': 'application/json' } });
    assert.strictEqual(malformed.status, 400);
    assert.strictEqual(malformed.json && malformed.json.error && malformed.json.error.type, 'invalid_request');

    const big = await create(users.ewa, 'acc-joint', soBody({ amount: '10000.01' }));
    assert.strictEqual(big.status, 422, 'one transfer above the daily limit');
    assert.strictEqual(big.json && big.json.error && big.json.error.type, 'daily_limit_exceeded');
    assert.strictEqual((await create(users.ewa, 'acc-joint', soBody({ amount: '10000.00', reference: 'max' }))).status, 201, 'exactly the limit');

    await coreUpdate('acc-savings', { status: 'closed' });
    const closed = await create(users.ewa, 'acc-savings', soBody());
    assert.strictEqual(closed.status, 409, 'a closed account');
    assert.strictEqual(closed.json && closed.json.error && closed.json.error.type, 'conflict');

    const list = await call(users.ewa, 'GET', '/accounts/acc-joint/standing-orders?limit=100');
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.data.map((so) => so.reference), ['max'], 'a refused standing order was stored');
  });
});
