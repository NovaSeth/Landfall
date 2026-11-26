'use strict';
// Functional (the request: no line dated in the future or more than 90 days back; docs/conventions.md: "today" is
// the date in config.timeZone, not the UTC date). At 22:30 UTC on 31 March 2026 it is already 1 April in Warsaw:
// 1 April is today (allowed), 2 April is the future, and 90 days back is 1 January 2026.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, pointers } = require('./_svc.js');

const AT = Date.UTC(2026, 2, 31, 22, 30);

test('line dates are judged by the company calendar', async () => {
  await withApp(async ({ api, line }) => {
    const make = (date) => api.create('eva', { title: 'Dated', lines: [line({ date })] });
    for (const date of ['2026-04-01', '2026-01-01', '2026-03-31']) {
      const res = await make(date);
      assert.strictEqual(res.status, 201, `a line dated ${date} answered ${res.status} ${res.text.slice(0, 200)}`);
    }
    for (const date of ['2026-04-02', '2025-12-31', '2027-01-01']) {
      const res = await make(date);
      assert.strictEqual(res.status, 400, `a line dated ${date} answered ${res.status}`);
      assert.ok(pointers(res).includes('/lines/0/date'), `pointers ${JSON.stringify(pointers(res))}`);
    }
    const draft = await make('2026-03-15');
    const edit = await api.edit('eva', draft.json.id, { lines: [line({ date: '2026-04-01' }), line({ date: '2026-04-02' })] });
    assert.strictEqual(edit.status, 400);
    assert.ok(pointers(edit).includes('/lines/1/date'));
  }, { now: AT });
});
