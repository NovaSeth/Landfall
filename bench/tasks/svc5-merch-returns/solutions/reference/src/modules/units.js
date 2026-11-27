'use strict';
// Units of an order line that are already spoken for, by exchanges and by returns together. Both modules check and
// insert under the same line lock (lineLock), so a unit can be exchanged or returned, never both, never twice.

const OPEN_EXCHANGES = ['requested', 'approved'];
const OPEN_RETURNS = ['requested', 'refunding', 'refunded'];

const lineLock = (orderId, lineId) => `line:${orderId}:${lineId}`;

async function unitsHeld(db, orderId, lineId) {
  const sameLine = (row) => row.orderId === orderId && row.lineId === lineId;
  const [exchanges, returns] = await Promise.all([
    db.table('exchanges').select((x) => sameLine(x) && OPEN_EXCHANGES.includes(x.status)),
    db.table('returns').select((r) => sameLine(r) && OPEN_RETURNS.includes(r.status)),
  ]);
  return [...exchanges, ...returns].reduce((sum, row) => sum + row.quantity, 0);
}

module.exports = { unitsHeld, lineLock };
