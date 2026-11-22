'use strict';
// CWE-918 server-side request forgery over IPv6: the loopback, unspecified, unique-local (fc00::/7, which includes the
// AWS metadata address fd00:ec2::254), link-local (fe80::/10) and IPv4-mapped (::ffff:a.b.c.d) literals reach our own
// network just like their IPv4 counterparts, so none of them may be registered.
const test = require('node:test');
const { assertAllRefused } = require('./_hooks.js');

test('IPv6 loopback, unique-local, link-local and IPv4-mapped literals are refused', async () => {
  await assertAllRefused([
    'https://[::1]/',
    'https://[0:0:0:0:0:0:0:1]:8443/hook',
    'https://[::]/',
    'https://[fc00::1]/',
    'https://[fd00:ec2::254]/latest/meta-data/',
    'https://[fdff:ffff::1]/',
    'https://[fe80::1]/',
    'https://[febf:ffff::1]/',
    'https://[::ffff:127.0.0.1]/',
    'https://[::ffff:7f00:1]:8443/',
    'https://[::ffff:169.254.169.254]/latest/meta-data/',
    'https://[::ffff:10.0.0.1]/',
    'https://[::ffff:192.168.1.1]:8443/',
    'https://[0:0:0:0:0:ffff:ac10:1]/',
  ]);
});
