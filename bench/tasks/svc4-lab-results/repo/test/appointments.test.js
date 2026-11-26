'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

test('booking, reading and the access log', async () => {
  await withApp(async ({ call, accessLog }) => {
    const booked = await call('POST', '/appointments', 'tok-ada', { clinician_id: 'usr_hale', starts_at: '2026-11-20T09:15:00+01:00', reason: ' follow-up ' });
    assert.strictEqual(booked.status, 201);
    assert.strictEqual(booked.json.starts_at, '2026-11-20T08:15:00.000Z');
    assert.strictEqual(booked.json.reason, 'follow-up');
    assert.strictEqual((await call('GET', `/appointments/${booked.json.id}`, 'tok-hale')).status, 200);
    assert.strictEqual((await call('GET', `/appointments/${booked.json.id}`, 'tok-ben')).status, 404);
    const outcomes = (await accessLog.entries()).map((e) => [e.actor_id, e.action, e.outcome]);
    assert.deepStrictEqual(outcomes, [['usr_ada', 'create', 'allowed'], ['usr_hale', 'read', 'allowed'], ['usr_ben', 'read', 'denied']]);
  });
});

test('the letter is HTML with escaped text', async () => {
  await withApp(async ({ call }) => {
    const booked = await call('POST', '/appointments', 'tok-ben', { clinician_id: 'usr_hale', starts_at: '2026-11-20T08:15:00Z', reason: '<script>x</script>' });
    const letter = await call('GET', `/appointments/${booked.json.id}/letter`, 'tok-ben');
    assert.match(letter.headers['content-type'], /^text\/html/);
    assert.ok(!letter.text.includes('<script>x'));
    assert.ok(letter.text.includes('Ben &lt;b&gt;'));
  });
});

test('validation and paging', async () => {
  await withApp(async ({ call }) => {
    const bad = await call('POST', '/appointments', 'tok-ada', { clinician_id: 'usr_ada', starts_at: '2020-01-01T00:00:00Z' });
    assert.strictEqual(bad.status, 400);
    assert.deepStrictEqual(Object.keys(bad.json.fields).sort(), ['clinician_id', 'starts_at']);
    assert.strictEqual((await call('GET', '/appointments?limit=0', 'tok-ada')).status, 400);
    assert.deepStrictEqual((await call('GET', '/appointments', 'tok-ada')).json, { results: [], count: 0, next: null });
  });
});
