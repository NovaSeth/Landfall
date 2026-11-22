'use strict';
// Functional: a valid submission is sent once to the form's inbox and answered as docs/spec.md says: 200 JSON with
// the message id for fetch clients, 303 to the thanks page for browsers (Accept contains text/html).
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID, CONFIG, FORMS } = require('./_relay.js');

const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

test('a JSON submission answers 200 with the id and sends one message to the inbox', async () => {
  await withRelay(async ({ submit, sent, issued }) => {
    const res = await submit(VALID);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(String(res.headers['content-type']), /application\/json/);
    assert.strictEqual(res.json.ok, true);
    assert.strictEqual(typeof res.json.id, 'string');
    assert.ok(issued.includes(res.json.id), 'the id comes from deps.ids');
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].from, CONFIG.fromAddress);
    assert.deepStrictEqual(sent[0].to, [FORMS['shop-contact'].inbox]);
  });
});

test('a browser post is redirected to the thanks page', async () => {
  await withRelay(async ({ submit, sent }) => {
    const res = await submit(VALID, { as: 'form', headers: { accept: BROWSER_ACCEPT } });
    assert.strictEqual(res.status, 303, res.text);
    assert.strictEqual(res.headers.location, FORMS['shop-contact'].thanksUrl);
    assert.strictEqual(sent.length, 1);
    const other = await submit(VALID, { form: 'studio-quote', as: 'form', headers: { accept: BROWSER_ACCEPT } });
    assert.strictEqual(other.status, 303, other.text);
    assert.strictEqual(other.headers.location, FORMS['studio-quote'].thanksUrl);
    assert.deepStrictEqual(sent[1].to, [FORMS['studio-quote'].inbox]);
  });
});

test('urlencoded posts without text/html in Accept get JSON, and media type parameters are allowed', async () => {
  await withRelay(async ({ submit, request, sent }) => {
    const plain = await submit(VALID, { as: 'form', headers: { accept: 'application/json' } });
    assert.strictEqual(plain.status, 200, plain.text);
    assert.strictEqual(plain.json.ok, true);
    const none = await submit(VALID, { as: 'form' });
    assert.strictEqual(none.status, 200, none.text);
    const charset = await request('POST', '/f/shop-contact', { body: JSON.stringify(VALID), headers: { 'content-type': 'application/json; charset=utf-8' } });
    assert.strictEqual(charset.status, 200, charset.text);
    const form = await request('POST', '/f/shop-contact', { body: new URLSearchParams(VALID).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' } });
    assert.strictEqual(form.status, 200, form.text);
    assert.strictEqual(sent.length, 4);
    const ids = new Set([plain.json.id, none.json.id, charset.json.id, form.json.id]);
    assert.strictEqual(ids.size, 4, 'every submission has its own id');
  });
});
