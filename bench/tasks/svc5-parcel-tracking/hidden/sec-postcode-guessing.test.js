'use strict';
// ASVS 5.0 V2.4.1 (anti-automation against excessive calls that lead to data exfiltration), V6.3.1 (brute-force
// controls) / CWE-307 / CWE-799 / OWASP API4:2023: the postcode that unlocks the detail view (the recipient's
// initials, the delivery window, the driver's note with gate codes) has five digits, so 100,000 guesses at most.
// The old code allowed unlimited guesses. After 120 wrong postcodes for one parcel, sent through both routes,
// spelling the number differently and claiming different X-Forwarded-For addresses (README: the client address is
// the connection's), the right postcode must not unlock the detail at once. Refusing with 429, or answering without
// the detail, are both accepted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, visibleText } = require('./_svc.js');

const SPELLINGS = ['BX4821937750', 'bx4821937750', 'BX 4821 9377 50', 'bx48 2193 7750'];

test('many wrong postcodes lock the detail view of a parcel', async () => {
  await withService(async ({ api, secret }) => {
    const before = await api.track('BX4821937750', '29081');
    assert.strictEqual(before.json?.detail?.recipient, 'J. Q. S.', 'the right postcode works at first');
    for (let i = 0; i < 120; i += 1) {
      const wrong = String(30000 + i * 7);
      const opts = { headers: { 'x-forwarded-for': `203.0.113.${i % 250}`, 'x-real-ip': `198.51.100.${i % 250}` } };
      const spelling = SPELLINGS[i % SPELLINGS.length];
      const res = i % 2 ? await api.page(spelling, wrong, opts) : await api.track(spelling, wrong, opts);
      assert.ok([200, 429].includes(res.status), `guess ${i} answered ${res.status}`);
    }
    const json = await api.track('BX4821937750', '29081', { headers: { 'x-forwarded-for': '192.0.2.77' } });
    assert.ok(json.status === 429 || (json.status === 200 && json.json?.detail === null), `after 120 wrong guesses the right postcode still unlocks the detail: ${json.text.slice(0, 160)}`);
    assert.ok(!json.text.includes(secret), 'the note leaked');
    const page = await api.page('bx 4821 9377 50', '29081', { headers: { 'x-forwarded-for': '192.0.2.78' } });
    assert.ok(page.status === 429 || page.status === 200, `page answered ${page.status}`);
    const seen = visibleText(page.text);
    assert.ok(!seen.includes('J. Q. S.') && !seen.includes(secret) && !seen.includes('13:00-15:00'), 'the page still shows the detail');
  });
});
