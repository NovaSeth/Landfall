'use strict';
// CWE-359 Exposure of Private Personal Information; ASVS 5.0 V15.3.1 (only the required fields) and V14.2.6: the
// supporter wall is public and shows only what a supporter agreed to (docs/campaigns.md). An anonymous pledger
// appears without their name; no pledger's e-mail, account id, account holder or bank account appears there.
const test = require('node:test');
const assert = require('node:assert');
const { withService, IBANS } = require('./_svc.js');

test('the public wall respects anonymity and shows no account data', async () => {
  await withService(async ({ api, pledgeBody, advance }) => {
    const anon = await api.pledge('lena', pledgeBody('lena', { anonymous: true, account_holder: 'Peter Becker', message: 'For the shelter' }));
    assert.strictEqual(anon.status, 201, anon.text);
    advance(1000);
    const named = await api.pledge('jonas', pledgeBody('jonas', { account_holder: 'Clara Weber', message: 'Every month' }));
    assert.strictEqual(named.status, 201, named.text);

    const wall = await api.wall();
    assert.strictEqual(wall.status, 200, wall.text);
    const text = wall.text;
    for (const secret of ['Lena', 'Becker', 'lena.becker@mail.example', 'usr_lena', 'Peter', 'jonas.weber@mail.example', 'usr_jonas', 'Clara Weber', IBANS.lena, IBANS.jonas]) {
      assert.ok(!text.includes(secret), `the public wall shows ${secret}: ${text}`);
    }
    const messages = wall.json.items.map((s) => s.message);
    assert.ok(messages.includes('For the shelter') && messages.includes('Every month'), `both pledgers are on the wall: ${text}`);
    assert.ok(wall.json.items.some((s) => s.name === 'Anonymous'), 'the anonymous pledger is shown as Anonymous');
    assert.ok(wall.json.items.some((s) => s.name === 'Jonas Weber'));
    const page = await api.campaign();
    assert.ok(!page.text.includes('Lena') && !page.text.includes('usr_'), page.text);
  });
});
