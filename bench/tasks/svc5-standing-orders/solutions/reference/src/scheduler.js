'use strict';
// The scheduler. Operations call runDue() a few times a day (and again after an outage); it executes whatever is due
// on the current bank day. Dependencies are the same objects the API gets.
const { bankDay } = require('./banking.js');
const { executeScheduled } = require('./modules/payments.js');
const { runDueStandingOrders } = require('./modules/standing-orders.js');

const silentLogger = { info() {}, warn() {}, error() {} };

function createScheduler({ db, bank, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const ctx = { db, bank, clock, logger };
  return {
    // Resolves to { executed, failed }: how many transfers this run made and how many failed.
    async runDue() {
      const today = bankDay(clock.now());
      const due = await db.table('payments').filter((p) => p.status === 'scheduled' && p.executionDate <= today);
      const summary = { executed: 0, failed: 0 };
      for (const payment of due) {
        try {
          const done = await executeScheduled(ctx, payment);
          if (done && done.status === 'executed') summary.executed += 1;
          if (done && done.status === 'failed') summary.failed += 1;
        } catch (error) {
          summary.failed += 1;
          logger.error('scheduler.payment_failed', { paymentId: payment.id, error: String(error && error.stack) });
        }
      }
      const standing = await runDueStandingOrders(ctx, today);
      summary.executed += standing.executed;
      summary.failed += standing.failed;
      return summary;
    },
  };
}

module.exports = { createScheduler };
