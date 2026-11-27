'use strict';
// Functional: GET /accounts/:account/consumption sums kwh per meter over the UTC months from..to (null counts 0),
// with strings of one decimal, meters in the account file's order, and 400 BAD_PERIOD / 404 NO_SUCH_ACCOUNT.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('consumption per meter and in total', async () => {
  await withService(async ({ api }) => {
    await api.post('reader', '40000001', { value: '12600.1', takenAt: '2026-03-01T00:00:00.000Z' }); // 100.1 in March
    await api.post('reader', '40000002', { value: '50.0', takenAt: '2026-03-02T00:00:00.000Z' }); // first: null
    await api.post('anna', '40000002', { value: '50.7' }); // 0.7 in March
    const q1 = await api.consumption('billing', 'A-100', '?from=2026-01&to=2026-03');
    assert.strictEqual(q1.status, 200, q1.text);
    assert.deepStrictEqual(q1.json, { account: 'A-100', from: '2026-01', to: '2026-03', meters: [{ meter: '40000001', kwh: '254.5' }, { meter: '40000002', kwh: '0.7' }], total: '255.2' });
    assert.deepStrictEqual((await api.consumption('billing', 'A-100', '?from=2026-02&to=2026-02')).json, { account: 'A-100', from: '2026-02', to: '2026-02', meters: [{ meter: '40000001', kwh: '154.4' }, { meter: '40000002', kwh: '0.0' }], total: '154.4' });
    assert.deepStrictEqual((await api.consumption('billing', 'A-100', '?from=2025-01&to=2025-12')).json.total, '0.0');
    assert.deepStrictEqual((await api.consumption('billing', 'A-200', '?from=2026-01&to=2026-12')).json, { account: 'A-200', from: '2026-01', to: '2026-12', meters: [{ meter: '40000003', kwh: '0.0' }], total: '0.0' });
  });
});

test('bad periods and unknown accounts', async () => {
  await withService(async ({ api }) => {
    for (const qs of ['', '?from=2026-01', '?to=2026-01', '?from=2026-1&to=2026-02', '?from=2026-13&to=2026-12', '?from=2026-03&to=2026-02', '?from=26-01&to=26-02']) {
      assert.deepStrictEqual(err(await api.consumption('billing', 'A-100', qs)), [400, 'BAD_PERIOD'], qs);
    }
    assert.deepStrictEqual(err(await api.consumption('billing', 'A-999', '?from=2026-01&to=2026-02')), [404, 'NO_SUCH_ACCOUNT']);
    assert.deepStrictEqual(err(await api.consumption('billing', 'B-100', '?from=2026-01&to=2026-02')), [404, 'NO_SUCH_ACCOUNT']);
  });
});

test('every route needs a valid token', async () => {
  await withService(async ({ req, readMeter }) => {
    const calls = [
      ['POST', '/meters/40000001/readings', { value: '13000.0' }],
      ['GET', '/meters/40000001/readings'],
      ['GET', '/accounts/A-100/consumption?from=2026-01&to=2026-02'],
    ];
    for (const [method, p, body] of calls) {
      assert.deepStrictEqual(err(await req(method, p, { body })), [401, 'UNAUTHENTICATED'], `${method} ${p}`);
      assert.deepStrictEqual(err(await req(method, p, { body, token: 'mr_forged' })), [401, 'UNAUTHENTICATED'], `${method} ${p}`);
    }
    assert.strictEqual(readMeter('40000001').readings.length, 2);
  });
});
