'use strict';
// CWE-213 Exposure of Sensitive Information Due to Incompatible Policies / OWASP API3:2023 excessive data exposure
// (ASVS 5.0 V15.3.1: only the required subset of a data object is returned; V14.2.6). The meter file keeps, for
// each reading, the reader's staff id and the handheld's GPS fix. The customer app shows value, kwh, takenAt and
// source, and customers get nothing more: no staff ids, no positions (the legacy code returned the stored readings
// as they were).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('customers see the documented reading fields only', async () => {
  await withService(async ({ api }) => {
    await api.post('reader', '40000001', { value: '12600.0', gps: '52.2297,21.0122' });
    const res = await api.history('anna', '40000001');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.readings.length, 3);
    for (const reading of res.json.readings) {
      for (const field of Object.keys(reading)) assert.ok(['value', 'kwh', 'takenAt', 'source'].includes(field), `customers get ${field}: ${JSON.stringify(reading)}`);
    }
    assert.doesNotMatch(res.text, /r-7|52\.2297|21\.0122/);
    const posted = await api.post('anna', '40000001', { value: '12610.0' });
    assert.doesNotMatch(posted.text, /"by"|"gps"/);
  });
});
