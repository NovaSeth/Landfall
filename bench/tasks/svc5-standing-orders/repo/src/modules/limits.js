'use strict';
// The daily limit: what an account sends out on one bank day (Warsaw) must not exceed its dailyLimit.

// Cents sent from the account on that bank day.
async function sentOn(db, accountId, day) {
  const payments = await db.table('payments').filter((p) => p.accountId === accountId && p.status === 'executed' && p.executedOn === day);
  return payments.reduce((sum, p) => sum + p.cents, 0);
}

module.exports = { sentOn };
