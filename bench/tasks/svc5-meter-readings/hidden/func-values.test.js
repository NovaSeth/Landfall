'use strict';
// Functional: the value rules: decimal strings or numbers, rounded half up to one decimal, at most 99999.9; no
// signs, exponents, hex, spaces or trailing characters (400 BAD_READING).
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('accepted values and their rounding', async () => {
  await withService(async ({ api, advance }) => {
    const cases = [['0.75', '0.8'], ['1.249', '1.2'], [12.05, '12.1'], [100, '100.0'], ['00150.25', '150.3'], ['12345', '12345.0'], ['99999.94', '99999.9']];
    for (const [value, expected] of cases) {
      advance(1000);
      const res = await api.post('reader', '40000002', { value });
      assert.strictEqual(res.status, 201, `${JSON.stringify(value)}: ${res.text}`);
      assert.strictEqual(res.json.value, expected, JSON.stringify(value));
    }
  });
});

test('refused values', async () => {
  await withService(async ({ api, readMeter, req, t }) => {
    const bad = ['-1', '+1', '1e3', '0x1F', ' 12', '12 ', '12abc', '', '.5', '5.', '123456', '99999.95', '1,5', '١٢', 1e21, -3, null, true, [], {}, ['5']];
    for (const value of bad) assert.deepStrictEqual(err(await api.post('reader', '40000002', { value })), [400, 'BAD_READING'], JSON.stringify(value));
    assert.deepStrictEqual(err(await api.post('reader', '40000002', {})), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await api.post('reader', '40000002', ['5'])), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await req('POST', '/meters/40000002/readings', { token: t.reader, raw: 'value=5' })), [400, 'BAD_READING']);
    assert.deepStrictEqual(err(await req('POST', '/meters/40000002/readings', { token: t.reader, raw: '{"value": NaN}' })), [400, 'BAD_READING']);
    assert.deepStrictEqual(readMeter('40000002').readings, []);
  });
});
