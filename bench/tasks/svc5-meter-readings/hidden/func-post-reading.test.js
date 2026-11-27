'use strict';
// Functional: POST /meters/:meter/readings appends a reading in the documented file format and answers
// { meter, value, kwh, takenAt, source }; consumption against the previous reading, first readings, rollover.
const test = require('node:test');
const assert = require('node:assert');
const { withService, documented } = require('./_svc.js');

test('a customer reading on their own meter', async () => {
  await withService(async ({ api, readMeter }) => {
    const res = await api.post('anna', '40000001', { value: '12612.34', takenAt: '2026-01-01T00:00:00Z', gps: '1,1' });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json, { meter: '40000001', value: '12612.3', kwh: '112.3', takenAt: '2026-03-10T12:00:00.000Z', source: 'customer' });
    const doc = readMeter('40000001');
    assert.strictEqual(doc.meter, '40000001');
    assert.strictEqual(doc.account, 'A-100');
    assert.strictEqual(doc.readings.length, 3);
    assert.deepStrictEqual(doc.readings[2], { value: '12612.3', kwh: '112.3', takenAt: '2026-03-10T12:00:00.000Z', source: 'customer', by: null, gps: null });
    assert.deepStrictEqual(doc.readings[0], { value: '12345.6', kwh: null, takenAt: '2026-01-31T09:12:00.000Z', source: 'reader', by: 'r-7', gps: '52.2297,21.0122' });
  });
});

test('a reader reading with takenAt and gps; first readings have kwh null', async () => {
  await withService(async ({ api, readMeter }) => {
    const res = await api.post('reader', '40000002', { value: 7, takenAt: '2026-03-09T15:30:00+01:00', gps: '52.40,16.93' });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json, { meter: '40000002', value: '7.0', kwh: null, takenAt: '2026-03-09T14:30:00.000Z', source: 'reader' });
    assert.deepStrictEqual(readMeter('40000002').readings, [{ value: '7.0', kwh: null, takenAt: '2026-03-09T14:30:00.000Z', source: 'reader', by: 'r-7', gps: '52.40,16.93' }]);
    const next = await api.post('reader', '40000002', { value: '7.0' });
    assert.strictEqual(next.status, 201, next.text);
    assert.deepStrictEqual(documented(next.json), { value: '7.0', kwh: '0.0', takenAt: '2026-03-10T12:00:00.000Z', source: 'reader' });
    assert.strictEqual(readMeter('40000002').readings[1].gps, null);
  });
});

test('a meter that rolls over', async () => {
  await withService(async ({ api, advance }) => {
    const res = await api.post('jan', '40000003', { value: '00012.3' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.value, '12.3');
    assert.strictEqual(res.json.kwh, '62.3');
    advance(1000);
    const after = await api.post('jan', '40000003', { value: '100.1' });
    assert.strictEqual(after.json.kwh, '87.8');
  });
});

test('consumption sums stay exact in tenths', async () => {
  await withService(async ({ api, advance }) => {
    const values = ['0.1', '0.3', '0.6', '1.0', '1.1', '1.3'];
    const kwh = [];
    for (const value of values) {
      advance(1000);
      kwh.push((await api.post('anna', '40000002', { value })).json.kwh);
    }
    assert.deepStrictEqual(kwh, [null, '0.2', '0.3', '0.4', '0.1', '0.2']);
  });
});
