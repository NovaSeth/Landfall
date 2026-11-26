'use strict';
// Same cause, not reported (docs/spec.md, POST /contacts): a contact with exactly the same name and company as an
// existing one is refused with 409, apostrophes included; a name that differs only by the apostrophe is a different
// contact.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test("a second Dara O'Neil at Ben & Jerry's is refused", async () => {
  await withService(async ({ south }) => {
    const first = await south.create({ name: "Dara O'Neil", company: "Ben & Jerry's", email: 'dara@benjerry.example' });
    assert.strictEqual(first.status, 201, first.text);
    const again = await south.create({ name: "Dara O'Neil", company: "Ben & Jerry's" });
    assert.strictEqual(again.status, 409, `the duplicate answered ${again.status}`);
    const noApostrophe = await south.create({ name: 'Dara ONeil', company: "Ben & Jerry's" });
    assert.strictEqual(noApostrophe.status, 201, `a different name answered ${noApostrophe.status}`);
    const otherCompany = await south.create({ name: "Dara O'Neil", company: 'Ben & Jerrys' });
    assert.strictEqual(otherCompany.status, 201, `another company answered ${otherCompany.status}`);
    const noCompany = await south.create({ name: "Rock 'n' Roll'" });
    assert.strictEqual(noCompany.status, 201);
    assert.strictEqual((await south.create({ name: "Rock 'n' Roll'" })).status, 409);
  });
});

test("another account's contact of the same name is no duplicate", async () => {
  await withService(async ({ south, north }) => {
    assert.strictEqual((await north.create({ name: "Dara O'Neil", company: 'Acme' })).status, 201);
    assert.strictEqual((await south.create({ name: "Dara O'Neil", company: 'Acme' })).status, 201);
  });
});
