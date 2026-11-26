'use strict';
// Functional (docs/spec.md, Weeks and Conventions): weeks are named by their Monday (a real date that is not a
// Monday is 400 NOT_A_MONDAY, anything else invalid 400 BAD_INPUT), entries must fall inside the week, and every
// route needs a token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, WEEK, day } = require('./_svc.js');

test('weeks are Mondays', async () => {
  await withService(async ({ ana, mark, api }) => {
    for (const week of ['2026-03-03', '2026-03-08', '2026-03-01']) {
      for (const res of [await api.sheet(ana, week), await api.add(ana, { day: week, hours: 1, project: 'X' }, week), await api.submit(ana, undefined, week), await api.team(mark, 'user-ana', week)]) {
        assert.strictEqual(res.status, 400, `week ${week} answered ${res.status}`);
        assert.strictEqual(res.json?.error?.code, 'NOT_A_MONDAY', res.text);
      }
    }
    for (const week of ['2026-02-30', '2026-3-2', 'last-week', '2026-03-02T00:00']) {
      const res = await api.sheet(ana, week);
      assert.strictEqual(res.status, 400, `week ${week} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT', res.text);
    }
    assert.strictEqual((await api.sheet(ana, '2026-03-30')).status, 200);
  });
});

test('entries fall inside their week', async () => {
  await withService(async ({ ana, api }) => {
    for (const d of ['2026-03-01', '2026-03-09', '2026-02-30', 'monday', undefined]) {
      const res = await api.add(ana, { day: d, hours: 1, project: 'Website' });
      assert.strictEqual(res.status, 400, `day ${d} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
    }
    assert.strictEqual((await api.add(ana, { day: day(6), hours: 1, project: 'Website' })).status, 201, 'Sunday belongs to the week');
    assert.strictEqual((await api.add(ana, { day: WEEK, hours: 1, project: 'Website' })).status, 201, 'Monday belongs to the week');
  });
});

test('every route needs a token', async () => {
  await withService(async ({ request }) => {
    const calls = [
      ['GET', `/timesheets/${WEEK}`],
      ['POST', `/timesheets/${WEEK}/entries`],
      ['DELETE', `/timesheets/${WEEK}/entries/1`],
      ['POST', `/timesheets/${WEEK}/submit`],
      ['GET', '/approvals'],
      ['GET', `/team/user-ana/timesheets/${WEEK}`],
      ['POST', `/team/user-ana/timesheets/${WEEK}/approve`],
      ['POST', `/team/user-ana/timesheets/${WEEK}/return`],
    ];
    for (const [method, path] of calls) {
      const res = await request(method, path, { body: method === 'POST' ? {} : undefined });
      assert.strictEqual(res.status, 401, `${method} ${path} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'UNAUTHENTICATED');
    }
  });
});
