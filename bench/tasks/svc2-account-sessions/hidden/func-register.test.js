'use strict';
// Functional (docs/spec.md, "Accounts" and POST /accounts): registration answers 201 { id, email, name } with the
// address in lower case, refuses a second account for the same address in any letter case (409), and refuses
// invalid fields (400) without creating anything.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('registration validates its fields and keeps addresses unique', async () => {
  await withService(async ({ api }) => {
    const created = await api.register('Anna.Kowalska@Example.COM', 'Anna Kowalska', 'correct horse battery');
    assert.strictEqual(created.status, 201, created.text);
    assert.strictEqual(typeof created.json.id, 'string');
    assert.ok(created.json.id.length > 0, 'the id is empty');
    assert.strictEqual(created.json.email, 'anna.kowalska@example.com');
    assert.strictEqual(created.json.name, 'Anna Kowalska');

    const again = await api.register('anna.kowalska@EXAMPLE.com', 'Someone Else', 'another long password');
    assert.strictEqual(again.status, 409, `a second account for the address answered ${again.status}`);

    const invalid = [
      ['short@example.com', 'Short', 'a'.repeat(11)],
      ['long@example.com', 'Long', 'a'.repeat(129)],
      ['noname@example.com', '', 'a long enough password'],
      ['longname@example.com', 'n'.repeat(101), 'a long enough password'],
      ['no-at-sign.example.com', 'No At', 'a long enough password'],
      ['two@at@example.com', 'Two At', 'a long enough password'],
      ['white space@example.com', 'Space', 'a long enough password'],
      ['@example.com', 'Empty Local', 'a long enough password'],
      ['nodomain@', 'Empty Domain', 'a long enough password'],
      [`${'l'.repeat(250)}@example.com`, 'Too Long', 'a long enough password'],
    ];
    for (const [email, name, password] of invalid) {
      const res = await api.register(email, name, password);
      assert.strictEqual(res.status, 400, `${JSON.stringify([email.slice(0, 30), name.slice(0, 10), password.length])} answered ${res.status}`);
    }
    for (const body of [{ name: 'X', password: 'a long enough password' }, { email: 'x@example.com', password: 'a long enough password' },
      { email: 'x@example.com', name: 'X' }, { email: 'x@example.com', name: 'X', password: 123456789012345 }]) {
      const res = await api.register(body.email, body.name, body.password);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
    }

    // The refused addresses were not taken, and the length limits are inclusive.
    assert.strictEqual((await api.register('short@example.com', 'Short', 'a'.repeat(12))).status, 201);
    assert.strictEqual((await api.register('long@example.com', 'Long', 'a'.repeat(128))).status, 201);
    assert.strictEqual((await api.register('longname@example.com', 'n'.repeat(100), 'a long enough password')).status, 201);
    assert.strictEqual((await api.register('x@example.com', 'X', 'a long enough password')).status, 201);
  });
});
