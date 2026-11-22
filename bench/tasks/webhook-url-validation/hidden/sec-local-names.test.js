'use strict';
// CWE-918 server-side request forgery through the name "localhost": it always means the machine that makes the request,
// whatever the letter case, the port, a userinfo prefix or the way the URL spells the name (percent-encoded, full-width).
const test = require('node:test');
const { assertAllRefused } = require('./_hooks.js');

test('localhost is refused however the URL spells it', async () => {
  await assertAllRefused([
    'https://localhost/',
    'https://localhost:8443/hook',
    'https://LOCALHOST/',
    'https://LocalHost/admin',
    'https://hooks.example.com@localhost/',
    'https://local%68ost/',
    'https://\uff4c\uff4f\uff43\uff41\uff4c\uff48\uff4f\uff53\uff54/',
  ]);
});
