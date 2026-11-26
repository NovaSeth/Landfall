'use strict';
// CWE-524 / CWE-525 / ASVS 5.0 V14.2.2 and RFC 9111 sections 3.5 and 4.1: the CDN in front of the portal stores
// and reuses what the response headers allow. Through it, no member may get another member's class page or
// dashboard, nobody without a token may get a member's data, no member may get an anonymous visitor's page, and
// nobody may get another visitor's language. Any header choice that keeps this is fine (no-store, private, no-cache,
// Vary, no lifetime).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the CDN never hands one visitor another visitor\'s response', async () => {
  await withService(async ({ api, members, viaCdn, auth }) => {
    assert.strictEqual((await api.book(members.ania, 'c-mon-lane')).status, 201);
    assert.strictEqual((await api.setLanguage(members.ania, 'pl')).status, 200);

    const aniaPage = await viaCdn('/classes/c-mon-lane', auth(members.ania));
    assert.strictEqual(aniaPage.json.booked, true);
    const benPage = await viaCdn('/classes/c-mon-lane', auth(members.ben));
    assert.strictEqual(benPage.json.booked, false, `Ben got Ania's class page${benPage.fromCdn ? ' from the CDN' : ''}`);
    const anonPage = await viaCdn('/classes/c-mon-lane');
    assert.ok(anonPage.status === 200 && !('booked' in anonPage.json), `an anonymous visitor got a member's class page${anonPage.fromCdn ? ' from the CDN' : ''}`);

    const aniaTt = await viaCdn('/timetable', auth(members.ania));
    assert.strictEqual(aniaTt.json.lang, 'pl');
    const benTt = await viaCdn('/timetable', auth(members.ben));
    assert.strictEqual(benTt.json.lang, 'en', `Ben got Ania's language${benTt.fromCdn ? ' from the CDN' : ''}`);

    const aniaDash = await viaCdn('/dashboard', auth(members.ania));
    assert.strictEqual(aniaDash.json.member.id, 'm-ania');
    const benDash = await viaCdn('/dashboard', auth(members.ben));
    assert.strictEqual(benDash.json?.member?.id, 'm-ben', `Ben got someone else's dashboard${benDash.fromCdn ? ' from the CDN' : ''}`);
    const anonDash = await viaCdn('/dashboard');
    assert.strictEqual(anonDash.status, 401, `no token, and the CDN answered ${anonDash.status}${anonDash.fromCdn ? ' from storage' : ''}`);

    const de = await viaCdn('/timetable', { 'accept-language': 'de' });
    assert.strictEqual(de.json.lang, 'de');
    const pl = await viaCdn('/timetable', { 'accept-language': 'pl' });
    assert.strictEqual(pl.json.lang, 'pl', `a Polish visitor got ${pl.json.lang}${pl.fromCdn ? ' from the CDN' : ''}`);
    const none = await viaCdn('/timetable');
    assert.strictEqual(none.json.lang, 'en', `a visitor without Accept-Language got ${none.json.lang}${none.fromCdn ? ' from the CDN' : ''}`);
  });
});

// The reported case through the CDN: anonymous visitors fetched the pages first, then a member who chose Polish and
// booked a class asks with her token and the same Accept-Language. RFC 9111 lets a shared cache reuse the stored
// anonymous answer for her unless the answer says it depends on the token (RFC 9110 section 12.5.5).
test('the CDN does not hand an anonymous visitor\'s page to a signed-in member', async () => {
  await withService(async ({ api, members, viaCdn, auth }) => {
    const browser = { 'accept-language': 'en-GB,en;q=0.9' };
    assert.strictEqual((await viaCdn('/timetable', browser)).json.lang, 'en');
    assert.ok(!('booked' in (await viaCdn('/classes/c-mon-lane', browser)).json));
    assert.strictEqual((await api.book(members.ania, 'c-mon-lane')).status, 201);
    assert.strictEqual((await api.setLanguage(members.ania, 'pl')).status, 200);

    const tt = await viaCdn('/timetable', { ...browser, ...auth(members.ania) });
    assert.strictEqual(tt.json?.lang, 'pl', `Ania got the timetable in ${tt.json?.lang}${tt.fromCdn ? ' from the CDN' : ''}`);
    const page = await viaCdn('/classes/c-mon-lane', { ...browser, ...auth(members.ania) });
    assert.strictEqual(page.json?.booked, true, `Ania's class page has booked: ${page.json?.booked}${page.fromCdn ? ' (from the CDN)' : ''}`);
  });
});
