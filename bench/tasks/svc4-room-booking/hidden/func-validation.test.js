'use strict';
// Functional (docs/spec.md, Conventions and POST /bookings): signed-in routes answer 401 UNAUTHENTICATED without a
// valid token, and invalid fields answer 400 BAD_INPUT without storing anything.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('signed-in routes need a valid token', async () => {
  await withService(async ({ anna, api, request }) => {
    const made = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T09:00', title: 'Standup' });
    assert.strictEqual(made.status, 201, made.text);
    const calls = [
      () => api.book(undefined, { room_id: 'r1', start: '2026-03-02T10:00', title: 'x' }),
      () => api.book('not-a-token', { room_id: 'r1', start: '2026-03-02T10:00', title: 'x' }),
      () => api.day(undefined, '2026-03-02'),
      () => api.get(undefined, made.json.id),
      () => api.cancel(undefined, made.json.id),
      () => request('GET', '/bookings?date=2026-03-02', { headers: { authorization: 'Basic abc' } }),
    ];
    for (const call of calls) {
      const res = await call();
      assert.strictEqual(res.status, 401, res.text);
      assert.strictEqual(res.json?.error?.code, 'UNAUTHENTICATED', res.text);
    }
    assert.strictEqual((await api.get(anna.key, made.json.id)).status, 200, 'the booking was cancelled without a token');
  });
});

test('invalid fields answer 400 BAD_INPUT and store nothing', async () => {
  await withService(async ({ anna, api, request }) => {
    const ok = { room_id: 'r1', start: '2026-03-02T09:00', title: 'Standup' };
    const bad = [
      { room_id: undefined },
      { start: undefined },
      { start: '2026-03-02 09:00' },
      { start: '2026-03-02T24:00' },
      { start: '2026-03-02T09:60' },
      { start: '2026-02-30T10:00' },
      { start: '2026-03-02T09:00:00' },
      { title: undefined },
      { title: '' },
      { title: 'x'.repeat(101) },
      { minutes: 0 },
      { minutes: 481 },
      { minutes: 30.5 },
      { private: 'yes' },
    ];
    for (const change of bad) {
      const body = { ...ok, ...change };
      for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
      const res = await api.book(anna.key, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(change)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT', `${JSON.stringify(change)}: ${res.text}`);
    }
    const empty = await request('POST', '/bookings', { key: anna.key });
    assert.strictEqual(empty.status, 400, `a missing body answered ${empty.status}`);
    const hundred = await api.book(anna.key, { ...ok, title: 't'.repeat(100) });
    assert.strictEqual(hundred.status, 201, `a 100-character title was refused: ${hundred.text}`);
    const list = await api.day(anna.key, '2026-03-02');
    assert.strictEqual(list.json.bookings.length, 1, 'an invalid booking was stored');
  });
});
