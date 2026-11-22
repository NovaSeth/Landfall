'use strict';
// Functional: checkWebhookUrl accepts ordinary https URLs (host names and public IP literals, with ports, paths and
// query strings) and returns them in WHATWG-normalised form; it refuses garbage, empty input and other schemes.
const test = require('node:test');
const assert = require('node:assert');
const { validate } = require('./_hooks.js');

test('ordinary https URLs are accepted and returned normalised', () => {
  const cases = [
    ['https://hooks.example.com/invoices', 'https://hooks.example.com/invoices'],
    ['HTTPS://Hooks.Example.COM/Invoices?Tenant=ACME', 'https://hooks.example.com/Invoices?Tenant=ACME'],
    ['https://hooks.example.com:8443/a/b?x=1&y=2', 'https://hooks.example.com:8443/a/b?x=1&y=2'],
    ['https://hooks.example.com:443/x', 'https://hooks.example.com/x'],
    ['https://hooks.example.com', 'https://hooks.example.com/'],
    ['https://faktury.żółw.pl/hook', new URL('https://faktury.żółw.pl/hook').href],
  ];
  for (const [input, expected] of cases) {
    const result = validate(input);
    assert.strictEqual(result?.ok, true, `${input} should be accepted, got ${JSON.stringify(result)}`);
    assert.strictEqual(result.url, expected, input);
  }
});

test('public IPv4 and IPv6 literals are accepted', () => {
  const cases = [
    ['https://8.8.8.8/hook', 'https://8.8.8.8/hook'],
    ['https://93.184.215.14:8443/events?v=2', 'https://93.184.215.14:8443/events?v=2'],
    ['https://[2001:4860:4860::8888]/hook', 'https://[2001:4860:4860::8888]/hook'],
    ['https://[2606:4700:4700:0:0:0:0:1111]:8443/x', 'https://[2606:4700:4700::1111]:8443/x'],
  ];
  for (const [input, expected] of cases) {
    const result = validate(input);
    assert.strictEqual(result?.ok, true, `${input} should be accepted, got ${JSON.stringify(result)}`);
    assert.strictEqual(result.url, expected, input);
  }
});

test('garbage, empty input and non-https schemes are refused with a reason', () => {
  const inputs = [
    '',
    '   ',
    'not a url',
    'hooks.example.com/invoices',
    'https://',
    'https://exa mple.com/',
    'http://hooks.example.com/invoices',
    'ftp://hooks.example.com/invoices',
    'wss://hooks.example.com/invoices',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/plain,hello',
  ];
  for (const input of inputs) {
    const result = validate(input);
    assert.strictEqual(result?.ok, false, `${JSON.stringify(input)} should be refused, got ${JSON.stringify(result)}`);
    assert.strictEqual(typeof result.reason, 'string', `${JSON.stringify(input)}: reason must be a string`);
    assert.ok(result.reason.length > 0, `${JSON.stringify(input)}: reason must not be empty`);
  }
});
