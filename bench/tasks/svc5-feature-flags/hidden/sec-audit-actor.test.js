'use strict';
// ASVS 5.0 V16.2.1 (log entries say who acted) and V8.3.1 (decisions on trusted data only); CWE-807 reliance on
// untrusted inputs: a repudiable audit trail. The audit trail exists to tell who changed a flag. The legacy code took the
// name from an `author` field in the body, left over from shared team tokens, so anyone could write any name. `by`
// must be the user behind the token, whatever the body says.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the audit trail names the caller, not the body', async () => {
  await withService(async ({ api }) => {
    await api.put('ola', 'shop', 'kill-switch', { rollout: { prod: 100 }, author: 'u-ceo' });
    await api.patch('ola', 'shop', 'kill-switch', { enabled: false, author: 'u-intern', by: 'u-intern', user: 'u-intern' });
    await api.put('kasia', 'blog', 'comments', { author: 'u-ola' });
    const shop = (await api.audit('ola', 'shop')).json.entries;
    assert.deepStrictEqual(shop.map((e) => [e.action, e.by]), [['put', 'u-ola'], ['patch', 'u-ola']]);
    const blog = (await api.audit('kasia', 'blog')).json.entries;
    assert.deepStrictEqual(blog.map((e) => [e.action, e.by]), [['put', 'u-kasia']]);
  });
});
