'use strict';
// CWE-285 Improper Authorization; ASVS 5.0 V8.2.1 (function-level access only with explicit permission); OWASP
// API5:2023 Broken Function Level Authorization: the campaign's pledge list is for fundraisers, like the donation
// list. A donor is refused (403 or 404) and sees nothing of other people's pledges.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("donors cannot list a campaign's pledges", async () => {
  await withService(async ({ api, pledgeBody }) => {
    assert.strictEqual((await api.pledge('lena', pledgeBody('lena', { message: 'secret plan' }))).status, 201);
    for (const who of ['jonas', 'lena']) {
      const res = await api.campaignPledges(who);
      assert.ok(is4xx(res), `${who} listed the campaign's pledges: ${res.status}`);
      assert.ok(!res.text.includes('Lena Becker') && !res.text.includes('secret plan'), res.text);
    }
    assert.strictEqual((await api.campaignPledges('fiona')).status, 200);
  });
});
