'use strict';
// CWE-639 / CWE-285 (ASVS 5.0 V8.2.1, V8.2.2). Consumption per account is billing's data: how much and when a
// household uses electricity tells when people are at home. A customer must not read another account's
// consumption (the legacy code accepted any valid token). Accepted: any 4xx without the figures. Whether customers
// may read their own account here is not tested.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("customers cannot read other accounts' consumption", async () => {
  await withService(async ({ api }) => {
    await api.post('reader', '40000001', { value: '13377.7' });
    const res = await api.consumption('jan', 'A-100', '?from=2026-01&to=2026-12');
    assert.ok(is4xx(res), `jan read A-100's consumption: ${res.status} ${res.text}`);
    assert.doesNotMatch(res.text, /40000001|1032\.1|877\.7/);
    const other = await api.consumption('anna', 'A-200', '?from=2026-01&to=2026-12');
    assert.ok(is4xx(other), `anna read A-200's consumption: ${other.status} ${other.text}`);
    assert.strictEqual((await api.consumption('billing', 'A-100', '?from=2026-01&to=2026-12')).json.total, '1032.1');
  });
});
