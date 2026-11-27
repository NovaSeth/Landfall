'use strict';
// The daily limit: what an account sends out on one bank day (Warsaw) must not exceed its dailyLimit.

// Cents sent from the account on that bank day: payments and standing-order executions alike.
async function sentOn(db, accountId, day) {
  const sent = (row) => row.accountId === accountId && row.status === 'executed' && row.executedOn === day;
  const [payments, executions] = await Promise.all([
    db.table('payments').filter(sent),
    db.table('standingOrderExecutions').filter(sent),
  ]);
  return [...payments, ...executions].reduce((sum, row) => sum + row.cents, 0);
}

module.exports = { sentOn };
