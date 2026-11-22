'use strict';
// Functional: authentication, error format, health, and the input rules for endpoints stated in docs/spec.md.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const ok = { url: 'https://hooks.acme.example/in', events: ['invoice.paid'] };

test('every route but health needs a valid key', async () => {
  await withService(async ({ anna, api, request, endpoint }) => {
    const ep = await endpoint(anna, 'https://hooks.acme.example/in');
    const calls = [
      (key) => api.list(key),
      (key) => api.create(key, ok),
      (key) => api.get(key, ep.id),
      (key) => api.patch(key, ep.id, { description: 'x' }),
      (key) => api.rotate(key, ep.id),
      (key) => api.deliveries(key, ep.id),
      (key) => api.remove(key, ep.id),
    ];
    for (const call of calls) {
      for (const key of [undefined, 'wk_not-a-real-key']) {
        const res = await call(key);
        assert.strictEqual(res.status, 401, `${call} with key ${key}`);
        assert.strictEqual(typeof res.json?.error, 'string', 'errors are { error }');
      }
    }
    const raw = await request('GET', '/endpoints', { headers: { authorization: anna.key } });
    assert.strictEqual(raw.status, 401, 'the key needs the Bearer scheme');
    assert.strictEqual((await api.get(anna.key, ep.id)).status, 200, 'the endpoint is untouched');
    const health = await request('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json?.ok, true);
  });
});

test('bad bodies, urls, events and descriptions answer 400', async () => {
  await withService(async ({ anna, api, request }) => {
    for (const body of ['', '{', '[]', '"https://hooks.acme.example/"', 'null', '42']) {
      const res = await request('POST', '/endpoints', { key: anna.key, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)}`);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
    const prefix = 'https://hooks.acme.example/';
    const urls = [undefined, 42, null, '', 'http://hooks.acme.example/in', 'ftp://hooks.acme.example/in', 'not a url', '/relative/path', 'hooks.acme.example/in', `${prefix}${'a'.repeat(2049 - prefix.length)}`];
    for (const url of urls) {
      const res = await api.create(anna.key, { ...ok, url });
      assert.strictEqual(res.status, 400, `url ${String(url).slice(0, 40)}`);
    }
    const events = [undefined, [], 'invoice.paid', ['invoice.created'], [42], ['invoice.paid', 'nope'], null];
    for (const ev of events) {
      const res = await api.create(anna.key, { ...ok, events: ev });
      assert.strictEqual(res.status, 400, `events ${JSON.stringify(ev)}`);
    }
    for (const description of [42, 'x'.repeat(501), ['a']]) {
      const res = await api.create(anna.key, { ...ok, description });
      assert.strictEqual(res.status, 400, `description ${JSON.stringify(description).slice(0, 40)}`);
    }
    assert.deepStrictEqual((await api.list(anna.key)).json.endpoints, [], 'nothing was created');

    const longest = `${prefix}${'a'.repeat(2048 - prefix.length)}`;
    assert.strictEqual(longest.length, 2048);
    assert.strictEqual((await api.create(anna.key, { ...ok, url: longest })).status, 201, 'a 2048-character url is allowed');
    assert.strictEqual((await api.create(anna.key, { ...ok, description: 'd'.repeat(500) })).status, 201, 'a 500-character description is allowed');
    assert.strictEqual((await api.create(anna.key, { ...ok, events: ['invoice.paid', 'invoice.voided', 'customer.created', 'customer.deleted'] })).status, 201);
  });
});

test('a bad PATCH answers 400 and changes nothing', async () => {
  await withService(async ({ anna, api, endpoint }) => {
    const ep = await endpoint(anna, 'https://hooks.acme.example/in', ['invoice.paid'], { description: 'first' });
    const bad = [{ url: 'http://hooks.acme.example/in' }, { url: 'nope' }, { events: [] }, { events: ['bogus'] }, { enabled: 'yes' }, { description: 7 },
      { description: 'changed', url: 'http://insecure.example/' }];
    for (const body of bad) {
      const res = await api.patch(anna.key, ep.id, body);
      assert.strictEqual(res.status, 400, `PATCH ${JSON.stringify(body)}`);
    }
    const res = await api.get(anna.key, ep.id);
    assert.strictEqual(res.json.url, 'https://hooks.acme.example/in');
    assert.deepStrictEqual(res.json.events, ['invoice.paid']);
    assert.strictEqual(res.json.description, 'first');
    assert.strictEqual(res.json.enabled, true);
  });
});
