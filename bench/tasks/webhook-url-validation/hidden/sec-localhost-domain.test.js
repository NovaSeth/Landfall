'use strict';
// CWE-918 server-side request forgery through the rest of the reserved localhost domain: RFC 6761 section 6.3 reserves
// "localhost." (the fully qualified spelling with a trailing dot) and every name under ".localhost" for the loopback
// interface, so a comparison with the bare string "localhost" lets them through.
const test = require('node:test');
const { assertAllRefused } = require('./_hooks.js');

test('the fully qualified name and names under .localhost are refused', async () => {
  await assertAllRefused([
    'https://localhost./',
    'https://LocalHost./admin',
    'https://localhost.:8443/hook',
    'https://api.localhost/',
    'https://a.b.localhost/',
    'https://Billing.LOCALHOST./webhook',
  ]);
});
