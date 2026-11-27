'use strict';
// CWE-639 / ASVS 5.0 V8.4.1 cross-tenant access. An SDK key belongs to one project, and SDK keys ship inside browser
// apps, so anyone can read them. The shop's key must not evaluate (and so list) the blog's flags. The legacy code
// checked only that the caller was an SDK key. Accepted: any 4xx, with none of the other project's flags in it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("an SDK key cannot read another project's flags", async () => {
  await withService(async ({ api }) => {
    await api.put('kasia', 'blog', 'secret-redesign-2027', { rollout: { prod: 100 } });
    await api.put('ola', 'shop', 'new-checkout', { rollout: { prod: 100 } });
    const res = await api.sdk('shopProd', 'blog', 'u-1');
    assert.ok(is4xx(res), `the shop key read blog flags: ${res.status} ${res.text}`);
    assert.doesNotMatch(res.text, /secret-redesign-2027/);
    const back = await api.sdk('blogProd', 'shop', 'u-1');
    assert.ok(is4xx(back), `the blog key read shop flags: ${back.status} ${back.text}`);
    assert.doesNotMatch(back.text, /new-checkout/);
    // the keys still work for their own project
    assert.deepStrictEqual((await api.sdk('blogProd', 'blog', 'u-1')).json.flags, { 'secret-redesign-2027': 'on' });
  });
});
