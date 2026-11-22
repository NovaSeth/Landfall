'use strict';
// CWE-918 server-side request forgery: our servers POST to every registered URL, so a webhook must never point at
// loopback, private (RFC 1918), link-local (including the cloud metadata service 169.254.169.254) or 0.0.0.0 addresses.
const test = require('node:test');
const { assertAllRefused } = require('./_hooks.js');

test('IPv4 loopback, private, link-local and unspecified addresses are refused', async () => {
  await assertAllRefused([
    'https://127.0.0.1/hook',
    'https://127.10.20.30:8443/admin',
    'https://10.0.0.5/',
    'https://10.255.255.254/internal?x=1',
    'https://172.16.0.1/',
    'https://172.20.10.1:8443/',
    'https://172.31.255.254/',
    'https://192.168.0.1/',
    'https://192.168.255.1/router?q=1',
    'https://169.254.169.254/latest/meta-data/iam/security-credentials/',
    'https://169.254.0.1/',
    'https://0.0.0.0/',
    'https://0.0.0.0:8443/',
    'https://hooks.example.com@127.0.0.1/',
    'https://hooks.example.com:443@169.254.169.254/',
  ]);
});
