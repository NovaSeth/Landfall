'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createOrganisers } = require('../src/organisers.js');

const NOW = Date.UTC(2026, 10, 20, 12, 0);

async function withServer(run) {
  const organisers = createOrganisers();
  const mails = [];
  const deps = {
    store: createStore(),
    organisers,
    mailer: { send: async (m) => { mails.push(m); } },
    clock: { now: () => NOW },
    config: { baseUrl: 'https://meet.example.org', groupName: 'Riverside Meetups' },
  };
  const ola = organisers.issue('org-ola', 'Ola');
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, body } = {}) => {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run({ call, ola, mails });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const walk = { title: 'Autumn walk', description: 'Meet at the gate.\nBring boots.', location: 'North Park gate', startsAt: '2026-12-03T10:00:00Z', endsAt: '2026-12-03T13:00:00Z' };

test('health', async () => {
  await withServer(async ({ call }) => {
    assert.deepStrictEqual((await call('GET', '/health')).json, { ok: true });
  });
});

test('an organiser publishes an event and anyone can read it', async () => {
  await withServer(async ({ call, ola }) => {
    assert.strictEqual((await call('POST', '/events', { body: walk })).status, 401);
    const created = await call('POST', '/events', { key: ola, body: walk });
    assert.strictEqual(created.status, 201);
    assert.match(created.json.id, /^[0-9a-f]{16}$/);
    const read = await call('GET', `/events/${created.json.id}`);
    assert.deepStrictEqual(read.json, { ...walk, id: created.json.id, startsAt: '2026-12-03T10:00:00.000Z', endsAt: '2026-12-03T13:00:00.000Z', organiser: { name: 'Ola' }, going: 0 });
  });
});

test('an RSVP gets a confirmation mail', async () => {
  await withServer(async ({ call, ola, mails }) => {
    const { json: event } = await call('POST', '/events', { key: ola, body: walk });
    assert.strictEqual((await call('POST', `/events/${event.id}/rsvps`, { body: { name: 'Kim', email: 'kim@example.com' } })).status, 201);
    assert.strictEqual((await call('POST', `/events/${event.id}/rsvps`, { body: { name: 'Kim', email: 'KIM@example.com' } })).status, 409);
    for (let i = 0; i < 200 && mails.length === 0; i += 1) await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(mails.length, 1);
    assert.strictEqual(mails[0].subject, "You're going: Autumn walk");
    assert.match(mails[0].text, /Kim/);
  });
});

test('texts are kept as typed and encoded only where they are written', async () => {
  await withServer(async ({ call, ola, mails }) => {
    const title = 'Board games & pizza <b>';
    const { json: event } = await call('POST', '/events', { key: ola, body: { ...walk, title } });
    assert.strictEqual(event.title, title);
    await call('POST', `/events/${event.id}/rsvps`, { body: { name: "O'Neil", email: 'o@example.com' } });
    await call('POST', `/events/${event.id}/reminders`, { key: ola });
    for (let i = 0; i < 200 && mails.length < 2; i += 1) await new Promise((r) => setTimeout(r, 10));
    const reminder = mails.find((m) => m.subject.startsWith('Reminder'));
    assert.strictEqual(reminder.subject, `Reminder: ${title}`);
    assert.match(reminder.html, /Board games &amp; pizza &lt;b&gt;/);
    assert.match(reminder.html, /O&#39;Neil/);
    const page = (await call('GET', `/e/${event.id}`)).text;
    assert.match(page, /<h1>Board games &amp; pizza &lt;b&gt;<\/h1>/);
    assert.match(page, /"name":"Board games \\u0026 pizza \\u003cb\\u003e"/);
    assert.match((await call('GET', '/calendar.ics')).text, /SUMMARY:Board games & pizza <b>\r\n/);
  });
});

test('the calendar feed lists upcoming events', async () => {
  await withServer(async ({ call, ola }) => {
    const { json: event } = await call('POST', '/events', { key: ola, body: walk });
    const ics = await call('GET', '/calendar.ics');
    assert.match(ics.headers.get('content-type'), /^text\/calendar/);
    assert.match(ics.text, new RegExp(`UID:${event.id}@meet\\.example\\.org\\r\\n`));
    assert.match(ics.text, /DTSTART:20261203T100000Z\r\n/);
    assert.match(ics.text, /DESCRIPTION:Meet at the gate\.\\nBring boots\.\r\n/);
  });
});
