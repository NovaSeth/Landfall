'use strict';
// ASVS 5.0 V14.3.2 (sensitive data is sent with Cache-Control: no-store so browsers do not keep it) / CWE-525: the
// dashboard (name, credit balance, bookings) must say no-store; a class page answered to a signed-in member (it
// carries their booked flag) must not be marked cacheable by shared caches (no-store or private).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');
const { directives } = require('./_cdn.js');

test('member-specific responses are not left in caches', async () => {
  await withService(async ({ api, members }) => {
    const dash = await api.get('/dashboard', members.ania);
    assert.strictEqual(dash.status, 200);
    const dcc = directives(dash.headers['cache-control']);
    assert.ok(dcc.has('no-store'), `the dashboard was sent with Cache-Control: ${dash.headers['cache-control']}`);

    const page = await api.get('/classes/c-mon-lane', members.ania);
    assert.strictEqual(page.status, 200);
    const pcc = directives(page.headers['cache-control']);
    assert.ok(pcc.has('no-store') || pcc.has('private'), `a signed-in class page was sent with Cache-Control: ${page.headers['cache-control']}`);
    assert.ok(!pcc.has('public') && !pcc.has('s-maxage'), `a signed-in class page was sent with Cache-Control: ${page.headers['cache-control']}`);
  });
});
