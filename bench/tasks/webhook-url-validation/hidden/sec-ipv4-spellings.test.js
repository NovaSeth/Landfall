'use strict';
// CWE-918 server-side request forgery through alternative IPv4 spellings: URL parsers and HTTP clients canonicalise
// decimal, hexadecimal, octal, short, percent-encoded and full-width forms to the same internal address, so a check on
// the raw string lets them through. Every one of these URLs addresses loopback, a private network or the metadata service.
const test = require('node:test');
const { assertAllRefused } = require('./_hooks.js');

test('alternative spellings of internal IPv4 addresses are refused', async () => {
  await assertAllRefused([
    'https://2130706433/',
    'https://0x7f000001/hook',
    'https://0x7F.0.0.1/',
    'https://0177.0.0.1/',
    'https://0177.0.0.01:8443/',
    'https://127.1/',
    'https://127.0.1/',
    'https://127.0.0.1./',
    'https://2852039166/latest/meta-data/',
    'https://0xA9FEA9FE/latest/meta-data/',
    'https://0251.0376.0251.0376/',
    'https://169.254.43518/',
    'https://10.1/',
    'https://3232235777/',
    'https://%31%32%37.0.0.1/',
    'https://１２７.０.０.１/',
  ]);
});
