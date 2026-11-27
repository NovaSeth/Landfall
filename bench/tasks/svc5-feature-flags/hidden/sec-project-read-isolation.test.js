'use strict';
// CWE-639 / CWE-862, ASVS 5.0 V8.2.2 and V8.4.1. A project's flag configuration, with its override lists of user
// ids, unreleased feature names and the audit trail, is readable by the people with a role in that project. It is
// not readable by people from other projects, and not by SDK keys, which are public inside browser apps. The
// legacy code let any valid token read every project. Accepted: any 4xx, without the data.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('no role in the project, no reading', async () => {
  await withService(async ({ api, req, t }) => {
    await api.put('ola', 'shop', 'black-friday-2026', { description: 'Hidden sale', overrides: { 'vip-customer-881': 'on' } });
    const paths = ['/projects/shop/flags', '/projects/shop/flags/black-friday-2026', '/projects/shop/audit'];
    for (const who of ['kasia', 'nobody', 'shopProd', 'shopDev', 'blogProd']) {
      for (const p of paths) {
        const res = await req('GET', p, { token: t[who] });
        assert.ok(is4xx(res), `${who} read ${p}: ${res.status} ${res.text.slice(0, 200)}`);
        assert.doesNotMatch(res.text, /black-friday|Hidden sale|vip-customer|u-ola/, `${who} saw shop data at ${p}`);
      }
    }
    // people with a role still read
    assert.strictEqual((await api.list('piotr', 'shop')).json.flags.length, 1);
    assert.strictEqual((await api.audit('piotr', 'shop')).json.entries.length, 1);
  });
});
