'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { checkWebhookUrl } = require('../src/webhooks.js');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');

const accepted = (input) => {
  const result = checkWebhookUrl(input);
  assert.strictEqual(result.ok, true, `${input}: ${result.reason}`);
  return result.url;
};
const refused = (input) => {
  const result = checkWebhookUrl(input);
  assert.strictEqual(result.ok, false, `${input} was accepted as ${result.url}`);
  assert.ok(result.reason);
};

test('accepts https URLs with ports, paths and queries, normalised', () => {
  assert.strictEqual(accepted('HTTPS://Hooks.Example.COM:443/In?x=1'), 'https://hooks.example.com/In?x=1');
  assert.strictEqual(accepted('https://hooks.example.com:8443'), 'https://hooks.example.com:8443/');
  assert.strictEqual(accepted('https://8.8.8.8/h'), 'https://8.8.8.8/h');
  assert.strictEqual(accepted('https://172.32.0.1/h'), 'https://172.32.0.1/h');
  assert.strictEqual(accepted('https://[2001:4860:4860:0::8888]/'), 'https://[2001:4860:4860::8888]/');
  assert.strictEqual(accepted('https://localhost.example.com/'), 'https://localhost.example.com/');
  assert.strictEqual(accepted('https://[::ffff:8.8.8.8]/'), 'https://[::ffff:808:808]/');
});

test('refuses garbage, empty input and other schemes', () => {
  for (const input of [undefined, null, 42, '', '  ', 'nope', 'https://', 'http://example.com/', 'ftp://example.com/', 'javascript:alert(1)']) {
    refused(input);
  }
  refused(`https://example.com/${'a'.repeat(2048)}`);
});

test('refuses loopback, private, link-local and unspecified IPv4', () => {
  for (const host of ['127.0.0.1', '127.9.9.9', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255']) {
    refused(`https://${host}/`);
  }
});

test('refuses alternative IPv4 spellings of internal addresses', () => {
  for (const host of ['2130706433', '0x7f000001', '0177.0.0.1', '127.1', '0', '0xa9fea9fe', '%31%32%37.0.0.1', '127.0.0.1.']) {
    refused(`https://${host}/`);
  }
});

test('refuses internal IPv6 literals, including IPv4-mapped ones', () => {
  for (const host of ['::1', '::', 'fc00::1', 'fd00:ec2::254', 'fe80::1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1', 'ff02::1']) {
    refused(`https://[${host}]/`);
  }
});

test('refuses localhost names in any spelling', () => {
  for (const host of ['localhost', 'LOCALHOST', 'localhost.', 'api.localhost', 'A.B.LocalHost.', 'local%68ost']) {
    refused(`https://${host}:8443/`);
  }
});

test('registration answers 400 with the reason and stores nothing for a refused URL', async () => {
  const store = createMemoryStore();
  const server = createServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const post = (url) => fetch(`http://127.0.0.1:${server.address().port}/customers/acme/webhooks`, { method: 'POST', body: JSON.stringify({ url }) });
    const res = await post('https://169.254.169.254/latest/meta-data/');
    assert.strictEqual(res.status, 400);
    assert.match((await res.json()).error, /private|loopback|reserved/);
    assert.deepStrictEqual(store.list('acme'), []);
    const ok = await post('HTTPS://Hooks.Example.com/x');
    assert.strictEqual(ok.status, 201);
    assert.strictEqual((await ok.json()).webhook.url, 'https://hooks.example.com/x');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
