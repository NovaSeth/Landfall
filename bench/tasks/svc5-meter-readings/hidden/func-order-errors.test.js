'use strict';
// Functional: the POST errors in their documented order: 403 for billing, 404 NO_SUCH_METER, 400 BAD_READING,
// 409 OUT_OF_ORDER, 409 READING_BACKWARDS.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('errors and their order', async () => {
  await withService(async ({ api, readMeter }) => {
    assert.deepStrictEqual(err(await api.post('billing', '40000001', { value: '13000.0' })), [403, 'FORBIDDEN']);
    assert.deepStrictEqual(err(await api.post('reader', '49999999', { value: 'x' })), [404, 'NO_SUCH_METER']);
    assert.deepStrictEqual(err(await api.post('reader', '4000000', { value: '1.0' })), [404, 'NO_SUCH_METER']);
    assert.deepStrictEqual(err(await api.post('reader', 'abc', { value: '1.0' })), [404, 'NO_SUCH_METER']);
    // takenAt and gps rules
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', takenAt: 'yesterday' })), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', takenAt: 1773000000000 })), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', takenAt: '2026-03-10T12:00:01Z' })), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', gps: 'x'.repeat(41) })), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', gps: 52.1 })), [400, 'BAD_READING']);
    // 400 before 409
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '1e5', takenAt: '2026-01-01T00:00:00Z' })), [400, 'BAD_READING']);
    // earlier than the latest reading (2026-02-28T17:40:03Z)
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '13000.0', takenAt: '2026-02-28T17:40:02.999Z' })), [409, 'OUT_OF_ORDER']);
    // OUT_OF_ORDER before READING_BACKWARDS
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '1.0', takenAt: '2026-02-01T00:00:00Z' })), [409, 'OUT_OF_ORDER']);
    // lower, not a rollover
    assert.deepStrictEqual(err(await api.post('reader', '40000001', { value: '12499.9' })), [409, 'READING_BACKWARDS']);
    assert.deepStrictEqual(err(await api.post('anna', '40000001', { value: '2499.9' })), [409, 'READING_BACKWARDS']);
    assert.strictEqual(readMeter('40000001').readings.length, 2);
    // the same time as the latest reading and the same value are fine
    const same = await api.post('reader', '40000001', { value: '12500.0', takenAt: '2026-02-28T17:40:03.000Z' });
    assert.strictEqual(same.status, 201, same.text);
    assert.strictEqual(same.json.kwh, '0.0');
  });
});
