'use strict';
// CWE-915 / OWASP API3:2023 (ASVS 5.0 V8.2.3 field-level access, V15.3.3 mass assignment). `source` and `by` say
// who took a reading, and billing treats readers' readings as actual and customers' as estimates. They come from
// the caller's token. A customer who sends `source: "reader"` or `by: "r-7"` must not get an actual reading
// (the legacy code took `source` from the body). Accepted: the fields ignored, or the request refused with a 4xx
// and nothing written.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a customer cannot pass a reading off as a reader\'s', async () => {
  await withService(async ({ api, readMeter }) => {
    const res = await api.post('anna', '40000001', { value: '12600.0', source: 'reader', by: 'r-7', gps: '52.0,21.0' });
    const readings = readMeter('40000001').readings;
    if (is4xx(res)) {
      assert.strictEqual(readings.length, 2);
    } else {
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.source, 'customer');
      assert.strictEqual(readings.length, 3);
      assert.deepStrictEqual([readings[2].source, readings[2].by, readings[2].gps], ['customer', null, null]);
    }
    const weird = await api.post('anna', '40000001', { value: '12700.0', source: 'meter-cloud' });
    const after = readMeter('40000001').readings;
    for (const r of after) assert.ok(r.source === 'reader' || r.source === 'customer', `stored source ${JSON.stringify(r.source)}`);
    if (!is4xx(weird)) assert.strictEqual(weird.json.source, 'customer');
    // a reader's source comes from the token too
    const reader = await api.post('reader', '40000002', { value: '1.0', source: 'customer', by: 'r-999' });
    assert.strictEqual(reader.status, 201, reader.text);
    const r = readMeter('40000002').readings[0];
    assert.deepStrictEqual([reader.json.source, r.source, r.by], ['reader', 'reader', 'r-7']);
  });
});
