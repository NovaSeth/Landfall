'use strict';
// CWE-639 / CWE-862, ASVS 5.0 V8.2.2 (data-specific access, IDOR/BOLA), OWASP API1:2023. Downloads and deletes go by
// attachment id, without the ticket in the path. The old download never asked whether the user may see the
// attachment's ticket (its ids were even sequential). A customer must not download or delete another customer's
// attachment by id: 404 or 403, without the file's bytes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS } = require('./_svc.js');

test("another ticket's attachment cannot be fetched or deleted by id", async () => {
  await withService(async ({ api }) => {
    const secret = 'PESEL 85010112345, faktura nr 2026/000042, IBAN PL61 1090 1014 0000 0712 1981 2874';
    const cara = (await api.upload(KEYS.cara, 'T-1', 'faktura.pdf', secret, { type: 'application/pdf' })).json;
    const image = (await api.upload(KEYS.cara, 'T-1', 'dowod.png', `PNG ${secret}`, { type: 'image/png' })).json;
    const dave = (await api.upload(KEYS.dave, 'T-2', 'mine.txt', 'dave only', { type: 'text/plain' })).json;

    for (const [key, id, what] of [[KEYS.dave, cara.id, "dave fetching cara's pdf"], [KEYS.dave, image.id, "dave fetching cara's image"], [KEYS.cara, dave.id, "cara fetching dave's file"], [KEYS.cleo, dave.id, "cleo fetching dave's file"]]) {
      const res = await api.download(key, id);
      assert.ok(res.status === 403 || res.status === 404, `${what} answered ${res.status}`);
      assert.ok(!res.text.includes('PESEL') && !res.text.includes('dave only'), `${what} got the file`);
    }
    for (const [key, id, what] of [[KEYS.dave, cara.id, "dave deleting cara's pdf"], [KEYS.cara, dave.id, "cara deleting dave's file"]]) {
      const res = await api.remove(key, id);
      assert.ok(res.status === 403 || res.status === 404, `${what} answered ${res.status}`);
    }
    assert.strictEqual((await api.download(KEYS.cleo, cara.id)).text, secret, 'members of the ticket still download it');
    assert.strictEqual((await api.download(KEYS.ola, dave.id)).text, 'dave only', 'agents still download it');
  });
});
