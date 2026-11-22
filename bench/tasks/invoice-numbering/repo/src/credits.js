'use strict';

// Prepaid credit of a tenant, in grosze, kept in the store under `credits:<tenantId>`.
const key = (tenantId) => `credits:${tenantId}`;

function checkAmount(amount) {
  if (!Number.isInteger(amount) || amount <= 0) throw new RangeError('amount must be a positive integer (grosze)');
}

async function creditBalance(store, tenantId) {
  return (await store.get(key(tenantId))) ?? 0;
}

// Resolves to the new balance.
async function addCredit(store, tenantId, amount) {
  checkAmount(amount);
  return store.update(key(tenantId), (balance = 0) => balance + amount);
}

// Resolves to the new balance; rejects with InsufficientCreditError (and changes nothing) when the credit is too low.
async function spendCredit(store, tenantId, amount) {
  checkAmount(amount);
  return store.update(key(tenantId), (balance = 0) => {
    if (balance < amount) throw new InsufficientCreditError(tenantId, balance, amount);
    return balance - amount;
  });
}

class InsufficientCreditError extends Error {
  constructor(tenantId, balance, amount) {
    super(`tenant ${tenantId} has ${balance} grosze of credit, ${amount} needed`);
    this.name = 'InsufficientCreditError';
  }
}

module.exports = { creditBalance, addCredit, spendCredit, InsufficientCreditError };
