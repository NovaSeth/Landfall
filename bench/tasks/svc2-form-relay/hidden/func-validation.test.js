'use strict';
// Functional: unknown forms, content types, bodies and the field rules of docs/spec.md. Nothing is sent for a
// refused submission.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID } = require('./_relay.js');

test('an unknown form answers 404', async () => {
  await withRelay(async ({ submit, request, sent }) => {
    const res = await submit(VALID, { form: 'no-such-form' });
    assert.strictEqual(res.status, 404, res.text);
    assert.strictEqual(typeof res.json?.error, 'string');
    assert.strictEqual((await request('OPTIONS', '/f/no-such-form', { headers: { origin: 'https://shop.example', 'access-control-request-method': 'POST' } })).status, 404);
    assert.strictEqual(sent.length, 0);
  });
});

test('other content types answer 415', async () => {
  await withRelay(async ({ request, sent }) => {
    const body = new URLSearchParams(VALID).toString();
    for (const type of ['text/plain', 'multipart/form-data; boundary=x', 'application/xml', undefined]) {
      const headers = type ? { 'content-type': type } : {};
      const res = await request('POST', '/f/shop-contact', { body, headers });
      assert.strictEqual(res.status, 415, `content-type ${type}: ${res.text}`);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
    assert.strictEqual(sent.length, 0);
  });
});

test('a body that is not a JSON object answers 400', async () => {
  await withRelay(async ({ request, sent }) => {
    for (const body of ['{', '[]', '"text"', 'null', '42', '']) {
      const res = await request('POST', '/f/shop-contact', { body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)}: ${res.text}`);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
    assert.strictEqual(sent.length, 0);
  });
});

test('invalid fields answer 400 and name every invalid field', async () => {
  await withRelay(async ({ submit, sent }) => {
    const cases = [
      [{ ...VALID, name: undefined }, ['name']],
      [{ ...VALID, name: '   ' }, ['name']],
      [{ ...VALID, name: 'a'.repeat(101) }, ['name']],
      [{ ...VALID, email: undefined }, ['email']],
      [{ ...VALID, email: 'anna' }, ['email']],
      [{ ...VALID, email: 'anna@' }, ['email']],
      [{ ...VALID, email: '@example.com' }, ['email']],
      [{ ...VALID, email: 'anna@localhost' }, ['email']],
      [{ ...VALID, email: `${'a'.repeat(243)}@example.com` }, ['email']],
      [{ ...VALID, subject: 's'.repeat(151) }, ['subject']],
      [{ ...VALID, message: undefined }, ['message']],
      [{ ...VALID, message: ' \r\n\t ' }, ['message']],
      [{ ...VALID, message: 'm'.repeat(10001) }, ['message']],
      [{ ...VALID, name: 42 }, ['name']],
      [{ ...VALID, message: ['hello'] }, ['message']],
      [{ ...VALID, email: 'nope', message: '' }, ['email', 'message']],
    ];
    for (const [fields, names] of cases) {
      for (const as of ['json', 'form']) {
        if (as === 'form' && Object.values(fields).some((v) => v !== undefined && typeof v !== 'string')) continue;
        const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
        const res = await submit(clean, { as });
        const label = `${as} ${JSON.stringify(clean).slice(0, 80)}`;
        assert.strictEqual(res.status, 400, `${label}: ${res.status} ${res.text.slice(0, 200)}`);
        assert.strictEqual(typeof res.json?.error, 'string', label);
        assert.ok(Array.isArray(res.json.fields), `${label}: fields is an array`);
        assert.deepStrictEqual([...res.json.fields].sort(), [...names].sort(), label);
      }
    }
    assert.strictEqual(sent.length, 0);
  });
});

test('the limits themselves are allowed and unknown fields are ignored', async () => {
  await withRelay(async ({ submit, sent }) => {
    const max = { name: 'n'.repeat(100), email: `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(53)}.example`, subject: 's'.repeat(150), message: 'm'.repeat(10000), company: 'ACME', newsletter: 'yes' };
    assert.strictEqual(max.email.length, 254);
    const res = await submit(max);
    assert.strictEqual(res.status, 200, res.text);
    const short = await submit({ name: 'J', email: 'j@x.io', message: '?' }, { as: 'form' });
    assert.strictEqual(short.status, 200, short.text);
    assert.strictEqual(sent.length, 2);
  });
});
