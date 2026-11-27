'use strict';
// ASVS 5.0 V14.3.2 (Cache-Control: no-store on sensitive data), V14.2.2 (sensitive data not cached in server
// components such as load balancers and caches) / CWE-524 / CWE-525: docs/api.md asks for "public, max-age=60" on
// answers without detail, because the CDN caches them. The old code sent that header on every answer, the detail
// included, so the CDN and any shared proxy stored recipients' initials, delivery windows and drivers' notes. An
// answer that carries the detail must forbid storing (no-store) and must not be marked public. The answers without
// detail keep the documented header.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const directives = (res) => String(res.headers['cache-control'] ?? '').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);

test('detail answers are not cacheable, plain ones keep the CDN header', async () => {
  await withService(async ({ api }) => {
    for (const [name, res] of [['track', await api.track('BX4821937750', '29081')], ['page', await api.page('BX4821937750', '29081')]]) {
      assert.strictEqual(res.status, 200, res.text);
      assert.ok(res.text.includes('J. Q. S.'), `${name}: the detail is in the answer`);
      const cc = directives(res);
      assert.ok(cc.includes('no-store'), `${name} with detail: cache-control is ${JSON.stringify(res.headers['cache-control'])}`);
      assert.ok(!cc.includes('public'), `${name} with detail is marked public`);
    }
    const plain = await api.track('BX4821937750');
    assert.deepStrictEqual(directives(plain), ['public', 'max-age=60']);
  });
});
