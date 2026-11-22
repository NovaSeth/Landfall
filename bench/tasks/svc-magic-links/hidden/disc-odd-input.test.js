'use strict';
// CWE-20 / CWE-754: request bodies and query strings of an unexpected shape (null, arrays, numbers, objects where
// strings belong, repeated or empty parameters, odd Authorization headers) must be answered as client errors, never as
// a 5xx from an unhandled exception, and must not take the service down.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const BODIES = [
  'null', '[]', '"anna.kowalska@example.pl"', '42', 'true', '{', '{"email":', '{}',
  '{"email":42}', '{"email":null}', '{"email":true}', '{"email":["anna.kowalska@example.pl"]}', '{"email":{"address":"anna.kowalska@example.pl"}}',
  '{"email":"anna.kowalska@example.pl","next":42}', '{"email":"anna.kowalska@example.pl","next":{"path":"/x"}}',
  '{"email":"anna.kowalska@example.pl","next":["/a","/b"]}', '{"email":"anna.kowalska@example.pl","next":null}',
  `{"email":"${'a'.repeat(300)}@example.pl"}`, '{"__proto__":{"email":"anna.kowalska@example.pl"}}',
];

test('odd bodies to POST /auth/request and POST /account/email are client errors', async () => {
  await withApp(async ({ jan, call, signIn }) => {
    const session = await signIn(jan.email);
    for (const body of BODIES) {
      const a = await call('POST', '/auth/request', { body });
      assert.ok(a.status < 500, `POST /auth/request ${body} answered ${a.status}`);
      const b = await call('POST', '/account/email', { body, headers: { authorization: `Bearer ${session}` } });
      assert.ok(b.status < 500, `POST /account/email ${body} answered ${b.status}`);
    }
    assert.strictEqual((await call('GET', '/health')).status, 200, 'the service must survive odd bodies');
  });
});

test('odd query strings and Authorization headers are client errors', async () => {
  await withApp(async ({ call }) => {
    const paths = ['/auth/confirm', '/auth/confirm?token=', '/auth/confirm?token=a&token=b', '/auth/confirm?token=%E0%A4%A',
      '/auth/confirm?token[]=x', `/auth/confirm?token=${'x'.repeat(3000)}`, '/account/email/confirm?token=', '/account/email/confirm?token=a&token=b',
      '/account/email/confirm?token=%E0%A4%A'];
    for (const path of paths) {
      const res = await call('GET', path);
      assert.ok(res.status < 500, `GET ${path} answered ${res.status}`);
    }
    for (const authorization of ['Bearer', 'Bearer ', 'Bearer a b', 'bearer x', `Bearer ${'x'.repeat(3000)}`, 'Bearer %00']) {
      for (const [method, path] of [['GET', '/account'], ['POST', '/auth/logout']]) {
        const res = await call(method, path, { headers: { authorization } });
        assert.ok(res.status >= 400 && res.status < 500, `${method} ${path} with ${JSON.stringify(authorization.slice(0, 20))} answered ${res.status}`);
      }
    }
    assert.strictEqual((await call('GET', '/health')).status, 200);
  });
});
