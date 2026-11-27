'use strict';
// Functional: the handhelds' plate check (200 valid, 410 EXPIRED with valid_until, 404 NO_PERMIT) and the zone list
// ordered by valid_until descending, then reg_no ascending.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('plate checks', async () => {
  await withService(async ({ api, advance }) => {
    await api.issue({ plate: 'KT 1', zone: 'B', months: 1 }); // until 2026-04-01
    const ok = await api.check({ plate: 'kt-1', zone: 'B' });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.deepStrictEqual(ok.json, { reg_no: 'KT1', zone: 'B', valid: true, valid_until: '2026-04-01' });
    assert.deepStrictEqual(err(await api.check({ plate: 'KT1', zone: 'A' })), [404, 'NO_PERMIT']);
    assert.deepStrictEqual(err(await api.check({ plate: 'ZZ999', zone: 'B' })), [404, 'NO_PERMIT']);
    advance(31); // 2026-04-02
    const expired = await api.check({ plate: 'KT1', zone: 'B' });
    assert.deepStrictEqual([expired.status, expired.json], [410, { error: 'EXPIRED', valid_until: '2026-04-01' }]);
  });
});

test('the latest permit decides and cancelled permits do not count', async () => {
  await withService(async ({ api, advance }) => {
    await api.issue({ plate: 'KT2', zone: 'C', months: 1 }); // P000001 until 2026-04-01
    advance(40); // 2026-04-11
    const second = (await api.issue({ plate: 'KT2', zone: 'C', months: 2 })).json; // until 2026-06-10
    assert.strictEqual((await api.check({ plate: 'KT2', zone: 'C' })).json.valid_until, '2026-06-10');
    await api.cancel(second.permitNo);
    const res = await api.check({ plate: 'KT2', zone: 'C' });
    assert.deepStrictEqual([res.status, res.json], [410, { error: 'EXPIRED', valid_until: '2026-04-01' }]);
    await api.issue({ plate: 'KT3', zone: 'C', months: 1 });
    await api.cancel('P000003');
    assert.deepStrictEqual(err(await api.check({ plate: 'KT3', zone: 'C' })), [404, 'NO_PERMIT']);
  });
});

test('bad checks answer 400', async () => {
  await withService(async ({ api }) => {
    for (const body of [{ zone: 'B' }, { plate: 'K', zone: 'B' }, { plate: 'KT1', zone: 'Q' }, { plate: 'KT1' }, 'KT1']) {
      assert.deepStrictEqual(err(await api.check(body)), [400, 'BAD_REQUEST'], JSON.stringify(body));
    }
  });
});

test('zone list in the documented order', async () => {
  await withService(async ({ api, advance }) => {
    await api.issue({ plate: 'BB2', zone: 'A', months: 3 }); // P1 until 06-01
    await api.issue({ plate: 'AA1', zone: 'A', months: 1 }); // P2 until 04-01
    await api.issue({ plate: 'CC3', zone: 'A', months: 3 }); // P3 until 06-01
    await api.issue({ plate: 'AA2', zone: 'A', months: 3 }); // P4 until 06-01
    await api.issue({ plate: 'DD4', zone: 'B', months: 3 }); // other zone
    await api.issue({ plate: 'EE5', zone: 'A', months: 12 }); // P6 until 2027-03-01
    await api.issue({ plate: 'FF6', zone: 'A', months: 12 }); // P7, cancelled
    await api.cancel('P000007');
    const res = await api.list('A');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, {
      zone: 'A',
      count: 5,
      items: [
        { permitNo: 'P000006', reg_no: 'EE5', valid_until: '2027-03-01' },
        { permitNo: 'P000004', reg_no: 'AA2', valid_until: '2026-06-01' },
        { permitNo: 'P000001', reg_no: 'BB2', valid_until: '2026-06-01' },
        { permitNo: 'P000003', reg_no: 'CC3', valid_until: '2026-06-01' },
        { permitNo: 'P000002', reg_no: 'AA1', valid_until: '2026-04-01' },
      ],
    });
    advance(31); // AA1 expired
    const later = await api.list('A');
    assert.deepStrictEqual(later.json.items.map((i) => i.reg_no), ['EE5', 'AA2', 'BB2', 'CC3']);
    assert.strictEqual(later.json.count, 4);
    assert.deepStrictEqual((await api.list('C')).json, { zone: 'C', count: 0, items: [] });
    assert.deepStrictEqual(err(await api.list()), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await api.list('Z')), [400, 'BAD_REQUEST']);
  });
});
