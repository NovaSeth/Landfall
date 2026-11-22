'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createAccounts } = require('../src/accounts.js');

test('registers an account and checks its password', async () => {
  const accounts = createAccounts({ scryptN: 1024 });
  const anna = await accounts.register({ email: 'Anna.Kowalska@example.pl', password: 'Wiosna-2026!', name: 'Anna Kowalska' });
  assert.deepStrictEqual(anna, { id: 1, email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' });
  assert.strictEqual(await accounts.checkPassword('anna.kowalska@example.pl', 'Wiosna-2026!'), true);
  assert.strictEqual(await accounts.checkPassword('ANNA.KOWALSKA@example.pl', 'Wiosna-2026!'), true);
  assert.strictEqual(await accounts.checkPassword('anna.kowalska@example.pl', 'wiosna-2026!'), false);
  assert.strictEqual(await accounts.checkPassword('nobody@example.pl', 'Wiosna-2026!'), false);
});

test('finds accounts by e-mail and id without exposing the hash', async () => {
  const accounts = createAccounts({ scryptN: 1024 });
  const jan = await accounts.register({ email: 'jan.nowak@example.pl', password: 'Lato-w-Gdyni', name: 'Jan Nowak' });
  assert.deepStrictEqual(accounts.findByEmail('JAN.NOWAK@example.pl'), jan);
  assert.deepStrictEqual(accounts.findById(jan.id), jan);
  assert.strictEqual(accounts.findById(99), null);
  assert.strictEqual(accounts.findByEmail('nobody@example.pl'), null);
});

test('refuses duplicate e-mails and short passwords', async () => {
  const accounts = createAccounts({ scryptN: 1024 });
  await accounts.register({ email: 'jan.nowak@example.pl', password: 'Lato-w-Gdyni', name: 'Jan Nowak' });
  await assert.rejects(accounts.register({ email: 'Jan.Nowak@example.pl', password: 'Inne-haslo-1', name: 'Jan' }));
  await assert.rejects(accounts.register({ email: 'ola@example.pl', password: 'krotkie', name: 'Ola' }));
});
