'use strict';
const { fail } = require('../errors.js');
const { codeMatches } = require('./codes.js');

const WRONG_CODE_LIMIT = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

function createKioskService({ store, clock, logger, limits }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  return {
    // Opens a locker for the code of the parcel waiting in it. Five wrong codes for a locker within 15 minutes lock
    // it until the oldest of them is 15 minutes old (docs/api.md).
    async collect(actor, { lockerId, code }) {
      const lockKey = `kiosk:${lockerId}`;
      if ((await limits.count(lockKey, LOCK_WINDOW_MS)) >= WRONG_CODE_LIMIT) {
        logger.warn('kiosk.locked', { lockerId, actor: actor.id });
        throw fail('rate_limited', `locker ${lockerId} is locked after too many wrong codes`);
      }
      const parcel = await store.findWaitingInLocker(lockerId);
      if (!parcel || !codeMatches(parcel.codeDigest, parcel.id, code)) {
        await limits.record(lockKey, LOCK_WINDOW_MS);
        logger.warn('kiosk.wrong_code', { lockerId, actor: actor.id });
        throw fail('forbidden', 'wrong code');
      }
      const collected = await store.updateParcel(parcel.id, { status: 'collected', collectedAt: nowIso() }, { status: 'waiting', codeDigest: parcel.codeDigest });
      if (!collected) throw fail('conflict', 'the parcel changed, try again');
      await limits.clear(lockKey);
      logger.info('parcel.collected', { parcelId: parcel.id, lockerId, actor: actor.id });
      return { parcelId: parcel.id, lockerId, opened: true };
    },
  };
}

module.exports = { createKioskService, WRONG_CODE_LIMIT, LOCK_WINDOW_MS };
