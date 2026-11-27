'use strict';
const crypto = require('node:crypto');
const { fail } = require('../errors.js');
const { generateCode, digestCode } = require('./codes.js');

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

function createParcelService({ store, clock, notifier, logger }) {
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

    async newCode(id) {
      const parcel = await store.getParcel(id);
      if (!parcel) throw fail('not_found', 'no such parcel');
      const code = generateCode();
      await store.updateParcel(id, { codeDigest: digestCode(id, code) });
      logger.info('parcel.new_code', { parcelId: id, code });
      await notify(parcel.residentId, `Harbour Court parcel room: your parcel from ${parcel.carrier} is in locker ${parcel.lockerId}. New pickup code: ${code}`);
      return { parcelId: id, sent: true };
    },
  };
}

module.exports = { createParcelService, parcelView };
