'use strict';
// Functional: POST /v1/purchases earns points at the tier rate with fractions dropped, a repeated receipt answers
// 200 with the original entry whatever the rest of the body says, and the documented input rules hold.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('earning at the tier rate, fractions dropped', async () => {
  await withService(async ({ tokens, api, historyOf }) => {
    const cases = [
      ['M000101', '4.99', 49], ['M000101', '7.5', 75], ['M000101', '3', 30], ['M000101', '0.05', 0],
      ['M000102', '2.30', 34], ['M000102', '12.30', 184], ['M000102', '0.06', 0], ['M000102', '10000.00', 150000],
    ];
    const start = { M000101: 250, M000102: 0 };
    let n = 0;
    for (const [memberNo, amount, points] of cases) {
      n += 1;
      const res = await api.purchase(tokens.till, { memberNo, receipt: `R-${n}`, amount });
      assert.strictEqual(res.status, 201, `${amount}: ${res.text}`);
      start[memberNo] += points;
      assert.deepStrictEqual(Object.keys(res.json).sort(), ['awarded', 'entryId', 'pointsBalance']);
      assert.strictEqual(res.json.awarded, points, `${amount} on ${memberNo}`);
      assert.strictEqual(res.json.pointsBalance, start[memberNo]);
      assert.strictEqual(typeof res.json.entryId, 'number');
    }
    const anna = await historyOf('M000101');
    assert.strictEqual(anna.length, 4, 'an earn of 0 points is still recorded');
    assert.deepStrictEqual(anna[0], { id: anna[0].id, type: 'earn', points: 0, at: new Date(NOW).toISOString(), ref: 'R-4' });
  });
});

test('a receipt counts once, and the repeat describes the original entry', async () => {
  await withService(async ({ tokens, api, balanceOf, historyOf }) => {
    const first = await api.purchase(tokens.till, { memberNo: 'M000102', receipt: 'T17-000981', amount: '12.30' });
    assert.strictEqual(first.status, 201, first.text);
    const again = await api.purchase(tokens.till, { memberNo: 'M000102', receipt: 'T17-000981', amount: '12.30' });
    assert.strictEqual(again.status, 200, again.text);
    assert.deepStrictEqual(again.json, { entryId: first.json.entryId, awarded: 184, pointsBalance: 184, duplicate: true });
    // Another till, another member, another amount: still the original.
    const other = await api.purchase(tokens.till2, { memberNo: 'M000101', receipt: 'T17-000981', amount: '99.00' });
    assert.strictEqual(other.status, 200, other.text);
    assert.deepStrictEqual(other.json, { entryId: first.json.entryId, awarded: 184, pointsBalance: 184, duplicate: true });
    assert.strictEqual(await balanceOf('M000102'), 184);
    assert.strictEqual(await balanceOf('M000101'), 250);
    assert.strictEqual((await historyOf('M000102')).length, 1);
    assert.strictEqual((await historyOf('M000101')).length, 0);
  });
});

test('input rules, unknown members and who may post', async () => {
  await withService(async ({ tokens, api, request, balanceOf, historyOf }) => {
    const bad = [
      { receipt: 'B-1', amount: '5.00' },
      { memberNo: 'M000101', amount: '5.00' },
      { memberNo: 'M000101', receipt: '', amount: '5.00' },
      { memberNo: 'M000101', receipt: 'x'.repeat(65), amount: '5.00' },
      { memberNo: 'M000101', receipt: 'B-2' },
      { memberNo: 'M000101', receipt: 'B-3', amount: 5 },
      { memberNo: 'M000101', receipt: 'B-4', amount: '12.345' },
      { memberNo: 'M000101', receipt: 'B-5', amount: '1e3' },
      { memberNo: 'M000101', receipt: 'B-6', amount: 'abc' },
      { memberNo: 'M000101', receipt: 'B-7', amount: '10000.01' },
      { memberNo: 'M000101', receipt: 'B-8', amount: '' },
      { memberNo: 101, receipt: 'B-9', amount: '5.00' },
    ];
    for (const body of bad) {
      const res = await api.purchase(tokens.till, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 80)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    for (const raw of ['', '{', '[]', '"M000101"']) {
      const res = await request('POST', '/v1/purchases', { token: tokens.till, body: raw });
      assert.strictEqual(res.status, 400, `body ${raw}`);
    }
    const longest = await api.purchase(tokens.till, { memberNo: 'M000101', receipt: 'y'.repeat(64), amount: '1.00' });
    assert.strictEqual(longest.status, 201, 'a 64-character receipt is fine');
    const unknown = await api.purchase(tokens.till, { memberNo: 'M000999', receipt: 'U-1', amount: '5.00' });
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 'NO_MEMBER');
    for (const token of [tokens.anna, tokens.staff]) {
      const res = await api.purchase(token, { memberNo: 'M000101', receipt: 'F-1', amount: '50.00' });
      assert.strictEqual(res.status, 403);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    assert.strictEqual(await balanceOf('M000101'), 260);
    assert.strictEqual((await historyOf('M000101')).length, 1);
  });
});
