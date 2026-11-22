'use strict';
// Functional: registration goes through the validator. An accepted URL is stored in normalised form; a refused one
// gets a 4xx answer and is not stored. The existing behaviour for a missing url stays.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_hooks.js');

test('an https URL is registered in normalised form', async () => {
  await withService(async ({ register, list }) => {
    const res = await register('acme', 'HTTPS://Hooks.Example.COM:443/invoices?tenant=acme');
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.json.webhook.url, 'https://hooks.example.com/invoices?tenant=acme');
    const stored = await list('acme');
    assert.strictEqual(stored.length, 1);
    assert.strictEqual(stored[0].url, 'https://hooks.example.com/invoices?tenant=acme');
    assert.deepStrictEqual(await list('globex'), []);
  });
});

test('a refused URL gets a 4xx answer and nothing is stored', async () => {
  await withService(async ({ register, list }) => {
    for (const url of ['http://hooks.example.com/invoices', 'not a url', 'ftp://hooks.example.com/', '']) {
      const res = await register('acme', url);
      assert.ok(res.status >= 400 && res.status < 500, `${JSON.stringify(url)} answered ${res.status}`);
    }
    assert.deepStrictEqual(await list('acme'), []);
    assert.strictEqual((await register('acme', 'https://hooks.example.com:8443/ok')).status, 201);
    assert.strictEqual((await list('acme')).length, 1);
  });
});
