'use strict';
// What worked keeps working (docs/spec.md): authentication and ownership, validation, RSVP rules, the reminder count,
// the upcoming list, the page and feed formats.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventBody, parseIcs, NOW } = require('./_svc.js');

const is4xx = (r) => r.status >= 400 && r.status < 500;

test('organiser routes need the right key', async () => {
  await withService(async ({ ola, ben, api }) => {
    assert.strictEqual((await api.create(undefined, eventBody())).status, 401);
    assert.strictEqual((await api.create('mo_unknown', eventBody())).status, 401);
    const created = await api.create(ola.key, eventBody({ title: 'Walk' }));
    assert.strictEqual(created.status, 201);
    const id = created.json.id;
    assert.strictEqual((await api.patch(ben.key, id, { title: 'Mine now' })).status, 403);
    assert.strictEqual((await api.remind(ben.key, id)).status, 403);
    assert.strictEqual((await api.patch(undefined, id, { title: 'x' })).status, 401);
    assert.strictEqual((await api.get(id)).json.title, 'Walk');
    assert.strictEqual((await api.get('0123456789abcdef')).status, 404);
    assert.strictEqual((await api.page('0123456789abcdef')).status, 404);
  });
});

test('validation is unchanged', async () => {
  await withService(async ({ ola, api, request }) => {
    for (const body of [
      eventBody({ title: '' }),
      eventBody({ title: '   ' }),
      eventBody({ title: 'two\nlines' }),
      eventBody({ title: 'tab\there' }),
      eventBody({ title: 'x'.repeat(121) }),
      eventBody({ location: undefined }),
      eventBody({ description: 'bell\u0007' }),
      eventBody({ description: 'x'.repeat(4001) }),
      eventBody({ startsAt: '2026-12-01 18:00' }),
      eventBody({ startsAt: '2026-12-05T18:00:00Z', endsAt: '2026-12-05T17:00:00Z' }),
      eventBody({ title: 42 }),
    ]) {
      const res = await api.create(ola.key, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 80)} answered ${res.status}`);
    }
    const bad = await request('POST', '/events', { key: ola.key, body: '{not json' });
    assert.strictEqual(bad.status, 400);
    const ok = await api.create(ola.key, eventBody({ title: '  Padded  ', description: 'line one\nline two' }));
    assert.strictEqual(ok.status, 201, ok.text);
    assert.strictEqual(ok.json.title, 'Padded');
    assert.strictEqual(ok.json.description, 'line one\nline two');
    assert.strictEqual(ok.json.organiser.name, 'Ola');
    assert.ok(is4xx(await api.rsvp(ok.json.id, { name: 'Kim', email: 'not-an-address' })));
    assert.ok(is4xx(await api.rsvp(ok.json.id, { name: '', email: 'kim@example.com' })));
    assert.strictEqual((await api.rsvp(ok.json.id, { name: 'Kim', email: 'kim@example.com' })).status, 201);
    assert.strictEqual((await api.rsvp(ok.json.id, { name: 'Kim', email: 'Kim@Example.com' })).status, 409);
    assert.strictEqual((await api.get(ok.json.id)).json.going, 1);
  });
});

test('reminders, the upcoming list, the page and the feed', async () => {
  await withService(async ({ ola, api, waitForMails }) => {
    const later = await api.create(ola.key, eventBody({ title: 'Later', startsAt: '2026-12-20T18:00:00Z', endsAt: '2026-12-20T20:00:00Z' }));
    const sooner = await api.create(ola.key, eventBody({ title: 'Sooner', startsAt: '2026-12-02T18:00:00Z', endsAt: '2026-12-02T20:00:00Z' }));
    const past = await api.create(ola.key, eventBody({ title: 'Past', startsAt: '2026-11-01T18:00:00Z', endsAt: '2026-11-01T20:00:00Z' }));
    for (const r of [later, sooner, past]) assert.strictEqual(r.status, 201, r.text);
    const listed = (await api.list()).json.events.map((e) => e.title);
    assert.deepStrictEqual(listed, ['Sooner', 'Later']);

    for (const email of ['a@example.com', 'b@example.com']) assert.strictEqual((await api.rsvp(sooner.json.id, { name: 'A', email })).status, 201);
    const sent = await api.remind(ola.key, sooner.json.id);
    assert.deepStrictEqual([sent.status, sent.json], [202, { sent: 2 }]);
    const reminders = await waitForMails((m) => m.subject === 'Reminder: Sooner', 2);
    assert.deepStrictEqual(reminders.map((m) => m.to).sort(), ['a@example.com', 'b@example.com']);
    assert.ok(reminders.every((m) => m.text.includes(`https://meet.example.org/e/${sooner.json.id}`)));
    assert.ok(reminders.every((m) => typeof m.html === 'string' && m.html.includes('Sooner')));

    const page = await api.page(sooner.json.id);
    assert.strictEqual(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html;\s*charset=utf-8/i);

    const ics = await api.ics();
    assert.match(ics.headers['content-type'], /^text\/calendar/);
    assert.ok(ics.text.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75), 'lines are folded at 75 octets');
    const events = parseIcs(ics.text);
    assert.deepStrictEqual(events.map((e) => e.SUMMARY), ['Sooner', 'Later']);
    assert.strictEqual(events[0].DTSTART, '20261202T180000Z');
    assert.strictEqual(events[0].URL, `https://meet.example.org/e/${sooner.json.id}`);
    assert.ok(NOW < Date.UTC(2026, 11, 2));
  });
});
