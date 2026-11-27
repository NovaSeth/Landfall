'use strict';
// Functional: GET /meters/:meter/readings: newest first, limit 12 by default, 1..100, errors in the documented
// order. Only the documented fields of each reading are compared.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err, documented } = require('./_svc.js');

test('history newest first with the default limit of 12', async () => {
  await withService(async ({ api, advance }) => {
    for (let i = 1; i <= 14; i += 1) {
      advance(60000);
      assert.strictEqual((await api.post('reader', '40000002', { value: `${i * 10}.5` })).status, 201);
    }
    const res = await api.history('anna', '40000002');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.meter, '40000002');
    assert.strictEqual(res.json.account, 'A-100');
    assert.strictEqual(res.json.readings.length, 12);
    assert.deepStrictEqual(res.json.readings.map((r) => r.value), [140, 130, 120, 110, 100, 90, 80, 70, 60, 50, 40, 30].map((v) => `${v}.5`));
    assert.deepStrictEqual(documented(res.json.readings[0]), { value: '140.5', kwh: '10.0', takenAt: '2026-03-10T12:14:00.000Z', source: 'reader' });
    const three = await api.history('reader', '40000002', '?limit=3');
    assert.deepStrictEqual(three.json.readings.map((r) => r.value), ['140.5', '130.5', '120.5']);
    assert.strictEqual((await api.history('reader', '40000002', '?limit=100')).json.readings.length, 14);
    assert.strictEqual((await api.history('reader', '40000002', '?limit=1')).json.readings.length, 1);
  });
});

test('seeded history and errors', async () => {
  await withService(async ({ api }) => {
    const res = await api.history('billing', '40000001');
    assert.deepStrictEqual(res.json.readings.map(documented), [
      { value: '12500.0', kwh: '154.4', takenAt: '2026-02-28T17:40:03.000Z', source: 'customer' },
      { value: '12345.6', kwh: null, takenAt: '2026-01-31T09:12:00.000Z', source: 'reader' },
    ]);
    for (const limit of ['0', '101', 'abc', '1.5', '-1', '']) {
      assert.deepStrictEqual(err(await api.history('reader', '40000001', `?limit=${limit}`)), [400, 'BAD_LIMIT'], limit);
    }
    assert.deepStrictEqual(err(await api.history('reader', '40009999', '?limit=0')), [404, 'NO_SUCH_METER']);
    assert.deepStrictEqual(err(await api.history('jan', '40000001')), [403, 'FORBIDDEN']);
    assert.deepStrictEqual(err(await api.history('jan', '40000001', '?limit=0')), [400, 'BAD_LIMIT']);
    assert.deepStrictEqual(err(await api.history('jan', '40000077')), [404, 'NO_SUCH_METER']);
    assert.strictEqual((await api.history('jan', '40000003')).status, 200);
  });
});
