'use strict';
// What worked keeps working: ordinary events are written exactly as the specification describes (plain values as
// they are, others in double quotes, fields in order), including failed sign-ins.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, linesOf, TS } = require('./_shop.js');

test('ordinary events keep their exact format', async () => {
  await withShop(async ({ book, patch, request, logText }) => {
    assert.strictEqual((await book({ note: '' })).status, 201);
    assert.strictEqual((await book({ name: 'Tom', bike: 'Brompton', date: '2026-11-06', note: 'Rear wheel wobbles' })).status, 201);
    assert.strictEqual((await patch(1001, { status: 'ready' })).status, 200);
    assert.strictEqual((await patch(1002, { comment: 'Spoke replaced' })).status, 200);
    assert.strictEqual((await patch(1002, { status: 'paid', comment: 'Paid by card' })).status, 200);
    assert.strictEqual((await request('GET', '/jobs/1001?x=1')).status, 401);
    assert.strictEqual((await request('GET', '/admin/log', { token: 'wrong' })).status, 401);
    assert.deepStrictEqual(linesOf(await logText(8)), [
      `ts=${TS} level=info event=booking.created job=1001 name="Anna Nowak" bike="Gazelle Orange C7" date=2026-11-05 note=""`,
      `ts=${TS} level=info event=booking.created job=1002 name=Tom bike=Brompton date=2026-11-06 note="Rear wheel wobbles"`,
      `ts=${TS} level=info event=job.status job=1001 status=ready by=mara`,
      `ts=${TS} level=info event=job.comment job=1002 by=mara text="Spoke replaced"`,
      `ts=${TS} level=info event=job.status job=1002 status=paid by=mara`,
      `ts=${TS} level=info event=job.comment job=1002 by=mara text="Paid by card"`,
      `ts=${TS} level=warn event=auth.failed path=/jobs/1001`,
      `ts=${TS} level=warn event=auth.failed path=/admin/log`,
    ]);
  });
});
