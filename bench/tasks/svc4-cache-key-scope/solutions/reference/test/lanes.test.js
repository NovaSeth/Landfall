'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createTokens } = require('../src/tokens.js');
const { createCache } = require('../src/cache.js');
const { fromAcceptLanguage } = require('../src/language.js');

const NOW = Date.UTC(2026, 10, 23, 6, 0);
const CLASSES = [
  { id: 'c-mon-lane', startsAt: '2026-11-23T18:00:00.000Z', capacity: 2, names: { en: 'Lane swim', pl: 'Pływanie torowe', de: 'Bahnenschwimmen' }, descriptions: { en: 'Open lanes.', pl: 'Wolne tory.', de: 'Freie Bahnen.' } },
  { id: 'c-tue-tech', startsAt: '2026-11-24T18:00:00.000Z', capacity: 8, names: { en: 'Technique', pl: 'Technika', de: 'Technik' }, descriptions: { en: 'Coached.', pl: 'Z trenerem.', de: 'Mit Trainer.' } },
];

async function withServer(run) {
  const clock = { now: () => NOW };
  const store = createStore({ classes: CLASSES, members: [{ id: 'm-ania', name: 'Ania', balance: 3 }] });
  const tokens = createTokens();
  const token = tokens.issue('m-ania');
  const server = createServer({ store, tokens, cache: createCache({ clock }), clock });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { auth, body, headers = {} } = {}) => {
    const h = { ...headers };
    if (auth) h.authorization = `Bearer ${auth}`;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ call, token });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Accept-Language', () => {
  assert.strictEqual(fromAcceptLanguage('pl-PL,pl;q=0.9,en;q=0.8'), 'pl');
  assert.strictEqual(fromAcceptLanguage('fr;q=1, de;q=0.5, en;q=0.7'), 'en');
  assert.strictEqual(fromAcceptLanguage('en;q=0, *'), 'en');
  assert.strictEqual(fromAcceptLanguage('fr'), null);
});

test('timetable and class page', async () => {
  await withServer(async ({ call }) => {
    const tt = await call('GET', '/timetable');
    assert.strictEqual(tt.status, 200);
    assert.deepStrictEqual(tt.json.classes.map((c) => [c.id, c.name, c.spotsLeft]), [['c-mon-lane', 'Lane swim', 2], ['c-tue-tech', 'Technique', 8]]);
    const page = await call('GET', '/classes/c-tue-tech?lang=de');
    assert.deepStrictEqual([page.json.lang, page.json.name, page.json.description], ['de', 'Technik', 'Mit Trainer.']);
    assert.strictEqual((await call('GET', '/classes/nope')).status, 404);
    assert.strictEqual((await call('GET', '/timetable?lang=fr')).status, 400);
  });
});

test('cached pages follow language and member; private data is never cached', async () => {
  await withServer(async ({ call, token }) => {
    assert.strictEqual((await call('GET', '/timetable')).json.lang, 'en');
    await call('PUT', '/me/language', { auth: token, body: { lang: 'pl' } });
    assert.strictEqual((await call('GET', '/timetable', { auth: token })).json.lang, 'pl');
    assert.strictEqual((await call('GET', '/timetable', { headers: { 'accept-language': 'de' } })).json.lang, 'de');
    await call('POST', '/classes/c-mon-lane/bookings', { auth: token });
    assert.strictEqual((await call('GET', '/classes/c-mon-lane', { auth: token })).json.booked, true);
    assert.ok(!('booked' in (await call('GET', '/classes/c-mon-lane')).json));
    assert.strictEqual((await call('GET', '/dashboard', { auth: token })).json.bookings.length, 1);
    await call('POST', '/sign-out', { auth: token });
    assert.strictEqual((await call('GET', '/dashboard', { auth: token })).status, 401);
  });
});

test('booking and the dashboard', async () => {
  await withServer(async ({ call, token }) => {
    assert.strictEqual((await call('GET', '/dashboard')).status, 401);
    const booked = await call('POST', '/classes/c-mon-lane/bookings', { auth: token });
    assert.deepStrictEqual([booked.status, booked.json], [201, { classId: 'c-mon-lane', balance: 2 }]);
    assert.strictEqual((await call('POST', '/classes/c-mon-lane/bookings', { auth: token })).status, 409);
    const dash = await call('GET', '/dashboard', { auth: token });
    assert.deepStrictEqual(dash.json.bookings.map((b) => b.classId), ['c-mon-lane']);
    assert.strictEqual(dash.json.balance, 2);
    assert.strictEqual((await call('DELETE', '/classes/c-mon-lane/bookings', { auth: token })).status, 204);
    assert.strictEqual((await call('DELETE', '/classes/c-mon-lane/bookings', { auth: token })).status, 404);
  });
});
