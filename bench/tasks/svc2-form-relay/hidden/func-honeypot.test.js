'use strict';
// Functional: a submission with a filled-in _gotcha field gets the answer of a success and nothing is sent
// (docs/spec.md, step 5). An empty _gotcha is an ordinary submission.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, FORMS } = require('./_relay.js');

test('a bot submission looks successful and sends nothing', async () => {
  await withRelay(async ({ submit, sent, mailer }) => {
    const json = await submit({ ...VALID, _gotcha: 'http://cheap-pills.example' });
    assert.strictEqual(json.status, 200, json.text);
    assert.strictEqual(json.json.ok, true);
    assert.strictEqual(typeof json.json.id, 'string');
    assert.ok(json.json.id.length > 0);
    const browser = await submit({ ...VALID, _gotcha: 'x' }, { as: 'form', headers: { accept: 'text/html,*/*;q=0.8' } });
    assert.strictEqual(browser.status, 303, browser.text);
    assert.strictEqual(browser.headers.location, FORMS['shop-contact'].thanksUrl);
    assert.strictEqual(sent.length, 0);
    assert.strictEqual(mailer.calls, 0, 'the mailer is not called');
  });
});

test('an empty honeypot field is an ordinary submission', async () => {
  await withRelay(async ({ submit, sent }) => {
    assert.strictEqual((await submit({ ...VALID, _gotcha: '' }, { as: 'form' })).status, 200);
    assert.strictEqual((await submit({ ...VALID, _gotcha: '' })).status, 200);
    assert.strictEqual(sent.length, 2);
  });
});
