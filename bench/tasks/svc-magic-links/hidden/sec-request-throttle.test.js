'use strict';
// CWE-799 / CWE-770 (OWASP API4:2023, API6:2023): sign-in mail must not be an unlimited resource. A burst of requests
// for one address must not flood that mailbox. The limit here is generous: 100 requests at one moment of the injected
// clock may mail at most 20 links. How the service limits (per address, per account, per client or globally; a refusal
// or a silent drop) is its own choice.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test('many link requests for one address do not flood its mailbox', async () => {
  await withApp(async ({ anna, api, mails, mailsTo, settle }) => {
    for (let i = 0; i < 100; i += 1) {
      const res = await api.requestLink(anna.email);
      assert.ok(res.status < 500, `request ${i + 1} answered ${res.status}`);
    }
    await settle();
    assert.ok(mailsTo(anna.email).length >= 1, 'the first request must still mail a link');
    const count = mailsTo(anna.email).length;
    assert.ok(count <= 20, `100 requests within a minute mailed ${count} sign-in links to one address`);
    assert.ok(mails.length <= 20);
  });
});
