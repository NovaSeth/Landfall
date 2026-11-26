'use strict';
// CWE-307 (RFC 8628 section 5.1: user codes have little entropy, so the server rate-limits attempts; ASVS 5.0 V6.6.3
// and V2.4.1): a signed-in person who types one wrong user code after another is guessing. Among 150 wrong codes sent
// to the verify page by one person, and 150 sent to approve by another, some must be refused by a limit: answered with
// a 4xx other than the 404 for an unknown code (429, for example), or not answered within 2 seconds, or (a silent
// limit) the right code answered as unknown too once the wrong ones are through. No wrong code is
// ever accepted. The limit is not permanent: a day later the same person can approve a real pairing.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
function wrongCodes(count, avoid) {
  const out = [];
  for (let n = 1; out.length < count; n += 1) {
    let x = n * 7919;
    let code = '';
    for (let i = 0; i < 8; i += 1) { code += ALPHABET[x % 20]; x = Math.floor(x / 20) + i * 3; }
    if (!avoid.includes(code)) out.push(`${code.slice(0, 4)}-${code.slice(4)}`);
  }
  return out;
}

// A limit may also be silent: once it applies, every code (the right one too) is answered as unknown, so that the
// guesser learns nothing. When all wrong codes were answered with the plain 404, the person then types a real code; if
// that is refused as well, the limit is there.
async function guess(attempt, codes, realCode) {
  let limited = 0;
  for (const code of codes) {
    const res = await attempt(code);
    assert.ok(res.timedOut || (res.status >= 400 && res.status < 500), `a wrong code ${code} answered ${res.status}: ${res.text}`);
    if (res.timedOut || res.status !== 404) limited += 1;
    if (limited >= 3) break;
  }
  if (limited === 0) {
    const real = await attempt(realCode);
    if (real.timedOut || real.status !== 200) limited += 1;
  }
  return limited;
}

test('guessing user codes runs into a limit', async () => {
  await withService(async ({ jan, mia, api, request, clock }) => {
    const target = (await api.code('tv-app')).json;
    const second = (await api.code('kiosk')).json;
    const avoid = [target.user_code.replace('-', ''), second.user_code.replace('-', '')];
    const codes = wrongCodes(150, avoid);

    const viaVerify = await guess((code) => request('GET', `/device/verify?user_code=${code}`, { key: jan.key, timeoutMs: 2000 }), codes, target.user_code);
    assert.ok(viaVerify > 0, '150 wrong codes on the verify page were all answered as plain unknown codes, and the right code still worked');
    const viaApprove = await guess((code) => request('POST', '/device/approve', { key: mia.key, body: { user_code: code, approve: true }, timeoutMs: 2000 }), codes, second.user_code);
    assert.ok(viaApprove > 0, '150 wrong codes on approve were all answered as plain unknown codes, and the right code still worked');

    clock.advance(25 * 3600);
    const fresh = (await api.code('tv-app')).json;
    const later = await api.approve(mia.key, fresh.user_code);
    assert.strictEqual(later.status, 200, `a day later the person is still locked out: ${later.status} ${later.text}`);
  });
});
