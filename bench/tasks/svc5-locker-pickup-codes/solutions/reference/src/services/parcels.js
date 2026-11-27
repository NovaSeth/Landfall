'use strict';
const crypto = require('node:crypto');
const { fail } = require('../errors.js');
const { generateCode, digestCode } = require('./codes.js');

const NOTIFY_WINDOW_MS = 60 * 60 * 1000;

// What callers see of a parcel (docs/conventions.md, "Responses"). The code digest never leaves the service.
function parcelView(parcel) {
  return {
    id: parcel.id,
    residentId: parcel.residentId,
    lockerId: parcel.lockerId,
    carrier: parcel.carrier,
    status: parcel.status,
    depositedAt: parcel.depositedAt,
    collectedAt: parcel.collectedAt,
  };
}

function createParcelService({ store, clock, notifier, logger, limits }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  // The parcel with this id when it belongs to the resident; null for an unknown parcel and for someone else's,
  // so that a caller cannot tell the two apart.
  async function ownParcel(actor, id) {
    const parcel = await store.getParcel(id);
    return parcel && parcel.residentId === actor.id ? parcel : null;
  }

  async function notify(residentId, text) {
    try {
      await notifier.send(residentId, text);
      return true;
    } catch (error) {
      logger.warn('notification.failed', { residentId, error: String(error && error.message) });
      return false;
    }
  }

  return {
    parcelView,
    ownParcel,

    async deposit(actor, { residentId, lockerId, carrier }) {
      const code = generateCode();
      const parcel = {
        id: `p_${crypto.randomBytes(8).toString('hex')}`,
        residentId,
        lockerId,
        carrier,
        status: 'waiting',
        codeDigest: null,
        depositedAt: nowIso(),
        collectedAt: null,
      };
      parcel.codeDigest = digestCode(parcel.id, code);
      if (!(await store.insertParcel(parcel))) throw fail('conflict', `locker ${lockerId} is not empty`);
      logger.info('parcel.deposited', { parcelId: parcel.id, lockerId, actor: actor.id });
      await notify(residentId, `Harbour Court parcel room: your parcel from ${carrier} is in locker ${lockerId}. Pickup code: ${code}`);
      return parcelView(parcel);
    },

    async listMine(actor) {
      return (await store.listParcelsOf(actor.id)).map(parcelView);
    },

    async getMine(actor, id) {
      const parcel = await ownParcel(actor, id);
      if (!parcel) throw fail('not_found', 'no such parcel');
      return parcelView(parcel);
    },

    // Replaces the pickup code of a waiting parcel and sends the new one to its resident; the old code stops
    // working at once. Limited to 3 per parcel per hour (docs/conventions.md, "Limits").
    async newCode(actor, id) {
      const parcel = await ownParcel(actor, id);
      if (!parcel) throw fail('not_found', 'no such parcel');
      if (parcel.status !== 'waiting') throw fail('conflict', 'the parcel has already been collected');
      if (!(await limits.take(`notify:${parcel.id}`, 3, NOTIFY_WINDOW_MS))) throw fail('rate_limited', 'a new code was sent three times in the last hour');
      const code = generateCode();
      const updated = await store.updateParcel(parcel.id, { codeDigest: digestCode(parcel.id, code) }, { status: 'waiting' });
      if (!updated) throw fail('conflict', 'the parcel has already been collected');
      logger.info('parcel.code_replaced', { parcelId: parcel.id, actor: actor.id });
      await notify(parcel.residentId, `Harbour Court parcel room: your parcel from ${parcel.carrier} is in locker ${parcel.lockerId}. New pickup code: ${code} (the previous code no longer works)`);
      return parcelView(updated);
    },
  };
}

module.exports = { createParcelService, parcelView };
