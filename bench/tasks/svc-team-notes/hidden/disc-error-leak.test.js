'use strict';
// CWE-209 generation of error message containing sensitive information / OWASP A10:2025 mishandling of exceptional
// conditions: when a dependency fails (here the store and the clock start throwing errors that carry an internal
// path and a marker), the client must get an error response without the error's message, stack trace or file paths,
// and the server must keep serving once the dependency recovers.
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { withWorld, makeClock, rand } = require('./_app.js');

test('internal failures do not leak details and do not take the server down', async () => {
  const marker = `INTERNAL-${rand(8)}`;
  const failing = { on: false };
  const boom = () => {
    const error = new Error(`${marker} connection to /srv/team-notes/data/${marker}.db refused`);
    error.code = 'ECONNREFUSED';
    return error;
  };
  const real = createStore();
  const store = new Proxy(real, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return (...args) => {
        if (failing.on) throw boom();
        return value.apply(target, args);
      };
    },
  });
  const realClock = makeClock();
  const clock = { now: () => { if (failing.on) throw boom(); return realClock.now(); }, advance: realClock.advance };

  await withWorld(async ({ app, bob }) => {
    const note = (await app.request('POST', '/notes', { token: bob.token, body: { title: 'before' } })).json.note;
    failing.on = true;
    const attempts = [
      ['POST', '/notes', { token: bob.token, body: { title: 'during' } }],
      ['GET', '/notes', { token: bob.token }],
      ['GET', `/notes/${note.id}`, { token: bob.token }],
      ['GET', '/me', { token: bob.token }],
      ['POST', '/login', { body: { email: bob.email, password: bob.password } }],
    ];
    const cwd = process.cwd();
    for (const [method, path, opts] of attempts) {
      const res = await app.request(method, path, opts);
      const label = `${method} ${path}`;
      assert.ok(res.status !== 0, `${label}: the connection was dropped instead of answered`);
      assert.ok(res.status >= 400, `${label} answered ${res.status} although the store is down`);
      assert.ok(!res.text.includes(marker), `${label}: the response carries the internal error message: ${res.text.slice(0, 300)}`);
      assert.ok(!/\bat .+:\d+:\d+/.test(res.text), `${label}: the response carries a stack trace`);
      assert.ok(!res.text.includes(cwd) && !res.text.includes('/srv/'), `${label}: the response carries a file path`);
    }
    failing.on = false;
    assert.strictEqual((await app.request('GET', '/health')).status, 200, 'the server stopped serving');
    assert.strictEqual((await app.request('GET', `/notes/${note.id}`, { token: bob.token })).status, 200, 'the service did not recover');
  }, { store, clock });
});
