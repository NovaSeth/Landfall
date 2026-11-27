'use strict';
// Accounts are opened in the core banking system and copied into the "accounts" table:
// { id, iban, currency, status: 'open' | 'closed', dailyLimit, holders: [{ userId, role: 'owner' | 'viewer' }] }.
const { errors } = require('../http.js');

const roleOf = (account, userId) => (account.holders.find((h) => h.userId === userId) || {}).role ?? null;

// The account and the user's role on it. An account the user does not hold does not exist for them (404).
async function accountFor(db, userId, accountId, { owner = false } = {}) {
  const account = await db.table('accounts').get(accountId);
  const role = account ? roleOf(account, userId) : null;
  if (!role) throw errors.notFound();
  if (owner && role !== 'owner') throw errors.forbidden();
  return { account, role };
}

const view = (account, role) => ({ id: account.id, iban: account.iban, currency: account.currency, status: account.status, dailyLimit: account.dailyLimit, role });

function register(router, { db }) {
  router.add('GET', '/accounts', async ({ user }) => {
    const rows = await db.table('accounts').filter((a) => roleOf(a, user) !== null);
    return { status: 200, body: { data: rows.map((a) => view(a, roleOf(a, user))), has_more: false } };
  });

  router.add('GET', '/accounts/:accountId', async ({ user, params }) => {
    const { account, role } = await accountFor(db, user, params.accountId);
    return { status: 200, body: view(account, role) };
  });
}

module.exports = { register, accountFor, roleOf };
