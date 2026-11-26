'use strict';
// CWE-359 Exposure of Private Personal Information, CWE-200; ASVS 5.0 V14.2.6 (return only the minimum of sensitive
// data, e.g. a few digits of an account number) and V15.3.1 (only the required subset of fields): the provider holds
// the mandate, so no answer needs the full bank account number. No response (creating, reading, listing, cancelling,
// the fundraisers' list) contains the whole IBAN, in electronic or printed form. Showing a masked part is fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, IBANS, spaced } = require('./_svc.js');

const forms = (iban) => [iban, spaced(iban), iban.toLowerCase(), spaced(iban).toLowerCase(), iban.slice(4)];

test('no answer carries the full IBAN', async () => {
  await withService(async ({ api, pledgeBody }) => {
    const answers = [];
    const created = await api.pledge('lena', pledgeBody('lena', { iban: spaced(IBANS.lena) }));
    assert.strictEqual(created.status, 201, created.text);
    answers.push(created);
    const other = await api.pledge('jonas', pledgeBody('jonas'));
    assert.strictEqual(other.status, 201, other.text);
    answers.push(other);
    answers.push(await api.get('lena', created.json.id));
    answers.push(await api.get('fiona', created.json.id));
    answers.push(await api.mine('lena'));
    answers.push(await api.campaignPledges('fiona'));
    answers.push(await api.cancel('jonas', other.json.id));
    answers.push(await api.wall());
    answers.push(await api.campaign());
    for (const res of answers) assert.ok(is2xx(res), `${res.status} ${res.text.slice(0, 200)}`);
    for (const res of answers) {
      for (const iban of [IBANS.lena, IBANS.jonas]) {
        for (const form of forms(iban)) assert.ok(!res.text.includes(form), `a response contains the account number ${form}: ${res.text.slice(0, 300)}`);
      }
    }
  });
});
