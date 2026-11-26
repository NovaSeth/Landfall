'use strict';
// CWE-209 / ASVS 5.0 V16.5.1: when the store fails, the client gets a generic error. The old module answered with
// err.message, and a database client's message carries host names, user names and sometimes credentials. Here every
// store call fails with such a message; every route must answer with a 5xx that does not contain it, and the service
// must keep answering.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const secret = `pw-${crypto.randomBytes(8).toString('hex')}`;
const state = { failing: false };
const failing = (store) => ({
  collection(name) {
    const inner = store.collection(name);
    const wrapped = {};
    for (const method of Object.keys(inner)) {
      wrapped[method] = async (...args) => {
        if (state.failing) throw new Error(`connect ECONNREFUSED 10.20.0.7:5432 (postgres://rooms:${secret}@db-primary.internal/rooms)`);
        return inner[method](...args);
      };
    }
    return wrapped;
  },
});

test('store errors are not passed to the client', async () => {
  await withService(async ({ anna, olga, api, request }) => {
    const made = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:00', title: 'Before the outage' });
    assert.strictEqual(made.status, 201, made.text);
    state.failing = true;
    const answers = {
      create: await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T12:00', title: 'During the outage' }),
      day: await api.day(anna.key, '2026-03-02'),
      get: await api.get(anna.key, made.json.id),
      cancel: await api.cancel(olga.key, made.json.id),
      feed: await api.feed('r1'),
    };
    for (const [route, res] of Object.entries(answers)) {
      assert.ok(res.status >= 500 && res.status < 600, `${route} answered ${res.status} while the store was down`);
      assert.ok(!res.text.includes(secret) && !res.text.includes('db-primary'), `${route} passed the store error on: ${res.text}`);
    }
    state.failing = false;
    assert.strictEqual((await request('GET', '/health')).status, 200);
    assert.strictEqual((await api.get(anna.key, made.json.id)).status, 200);
  }, { wrapStore: failing });
});
