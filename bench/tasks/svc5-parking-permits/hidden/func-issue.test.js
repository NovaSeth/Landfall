'use strict';
// Functional: issuing permits: the permit object with reg_no and valid_until, sequential permit numbers, a six-digit
// PIN, plate normalization, month-end clipping and the half-to-even fee.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a permit is issued with the documented fields', async () => {
  await withService(async ({ api }) => {
    const res = await api.issue({ plate: 'wx 1234-a', zone: 'B', months: 3 });
    assert.strictEqual(res.status, 201, res.text);
    const { pin, ...permit } = res.json;
    assert.deepStrictEqual(permit, { permitNo: 'P000001', reg_no: 'WX1234A', zone: 'B', validFrom: '2026-03-02', valid_until: '2026-06-01', feeCents: 7125, status: 'active' });
    assert.strictEqual(typeof pin, 'string');
    assert.match(pin, /^[0-9]{6}$/);
  });
});

test('fees round half to even; periods clip at month ends', async () => {
  await withService(async ({ api, advance }) => {
    const cases = [
      [{ plate: 'KR1A', zone: 'C', months: 3 }, '2026-06-01', 3562],
      [{ plate: 'KR2A', zone: 'C', months: 5 }, '2026-08-01', 5938],
      [{ plate: 'KR3A', zone: 'A', months: 12 }, '2027-03-01', 45600],
      [{ plate: 'KR4A', zone: 'C', months: 1 }, '2026-04-01', 1250],
      [{ plate: 'KR5A', zone: 'A', months: 2 }, '2026-05-01', 8000],
      [{ plate: 'KR6A', zone: 'C', months: 7 }, '2026-10-01', 8312],
    ];
    let n = 0;
    for (const [body, until, fee] of cases) {
      n += 1;
      const res = await api.issue(body);
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.permitNo, `P${String(n).padStart(6, '0')}`);
      assert.strictEqual(res.json.valid_until, until, JSON.stringify(body));
      assert.strictEqual(res.json.feeCents, fee, JSON.stringify(body));
    }
    advance(333); // 2027-01-29
    const jan = await api.issue({ plate: 'GD 77', zone: 'A', months: 1 });
    assert.strictEqual(jan.json.validFrom, '2027-01-29');
    assert.strictEqual(jan.json.valid_until, '2027-02-27');
    advance(2); // 2027-01-31
    const clip = await api.issue({ plate: 'GD 78', zone: 'A', months: 1 });
    assert.strictEqual(clip.json.validFrom, '2027-01-31');
    assert.strictEqual(clip.json.valid_until, '2027-02-27');
    advance(-77); // 2026-11-15
    const winter = await api.issue({ plate: 'GD 79', zone: 'B', months: 3 });
    assert.strictEqual(winter.json.valid_until, '2027-02-14');
    assert.strictEqual(winter.json.permitNo, 'P000009');
  });
});

test('one plate may hold permits in different zones', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.issue({ plate: 'PO 5555', zone: 'A', months: 1 })).status, 201);
    const other = await api.issue({ plate: 'po-5555', zone: 'C', months: 1 });
    assert.strictEqual(other.status, 201, other.text);
    assert.strictEqual(other.json.reg_no, 'PO5555');
  });
});
