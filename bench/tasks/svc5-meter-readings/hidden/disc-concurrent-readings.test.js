'use strict';
// CWE-362 lost update (ASVS 5.0 V15.4.2). A reading is a read-modify-write of the meter's file. When a customer and
// the reader, or a handheld that retries, send readings for one meter at the same moment, every reading that was
// answered 201 must be in the file, and the file must stay valid JSON in the documented format. The file store is
// slowed down as a network volume would be.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('simultaneous readings of one meter are all kept', async () => {
  await withService(async ({ api, readMeter }) => {
    const answers = await Promise.all([
      api.post('anna', '40000001', { value: '12600.0' }),
      api.post('reader', '40000001', { value: '12600.0', gps: 'a' }),
      api.post('anna', '40000001', { value: '12600.0' }),
      api.post('reader', '40000001', { value: '12600.0', gps: 'b' }),
      api.post('anna', '40000001', { value: '12600.0' }),
      api.post('reader', '40000001', { value: '12600.0', gps: 'c' }),
    ]);
    assert.ok(answers.every((a) => a.status === 201), `answers: ${answers.map((a) => a.status).join(', ')}`);
    const doc = readMeter('40000001');
    assert.strictEqual(doc.readings.length, 8, `${doc.readings.length - 2} of 6 readings were kept`);
    assert.deepStrictEqual(doc.readings.slice(2).map((r) => r.kwh).sort(), ['0.0', '0.0', '0.0', '0.0', '0.0', '100.0']);
    assert.deepStrictEqual(doc.readings.filter((r) => r.gps).map((r) => r.gps).sort(), ['52.2297,21.0122', 'a', 'b', 'c']);
  }, { wrapFiles: slow });
});
