'use strict';
// LEGACY. The old storage layer: prepared statements of the permits database, run in-process and synchronously
// with error-first callbacks. Parameters are bound the way the SQL driver binds them: numbers stay numbers, null
// stays null, everything else becomes a string.

const bind = (p) => (p === null || p === undefined ? null : typeof p === 'number' ? p : String(p));

function createLegacySql() {
  const permits = []; // rows: { permit_no, plate, zone, valid_from, valid_until, fee_cents, status, pin }
  let seq = 0;
  const pick = ({ permit_no, plate, zone, valid_from, valid_until, fee_cents, status }) => ({ permit_no, plate, zone, valid_from, valid_until, fee_cents, status });

  const statements = {
    // INSERT ... WHERE NOT EXISTS (an active permit for plate+zone valid until today or later)
    insertPermit([plate, zone, validFrom, validUntil, fee, pin, today]) {
      if (permits.some((r) => r.plate === plate && r.zone === zone && r.status === 'active' && r.valid_until >= today)) {
        throw Object.assign(new Error('Duplicate entry for key plate_zone_active'), { code: 'ER_DUP_ENTRY' });
      }
      seq += 1;
      const row = { permit_no: `P${String(seq).padStart(6, '0')}`, plate, zone, valid_from: validFrom, valid_until: validUntil, fee_cents: fee, status: 'active', pin };
      permits.push(row);
      return [pick(row)];
    },
    // SELECT permit_no, plate, zone, valid_from, valid_until, fee_cents, status FROM permits WHERE permit_no = ?
    byNo([no]) {
      return permits.filter((r) => r.permit_no === no).map(pick);
    },
    // ... WHERE permit_no = ? AND pin = ?
    byNoAndPin([no, pin]) {
      return permits.filter((r) => r.permit_no === no && r.pin === pin).map(pick);
    },
    // UPDATE permits SET status = 'cancelled' WHERE permit_no = ?
    cancel([no]) {
      const rows = permits.filter((r) => r.permit_no === no);
      for (const r of rows) r.status = 'cancelled';
      return rows.map(pick);
    },
    // UPDATE permits SET valid_until = ? WHERE permit_no = ?
    extend([validUntil, no]) {
      const rows = permits.filter((r) => r.permit_no === no);
      for (const r of rows) r.valid_until = validUntil;
      return rows.map(pick);
    },
    // ... WHERE plate = ? AND zone = ? AND status <> 'cancelled' ORDER BY valid_until DESC
    forPlateZone([plate, zone]) {
      return permits.filter((r) => r.plate === plate && r.zone === zone && r.status !== 'cancelled')
        .sort((a, b) => (a.valid_until < b.valid_until ? 1 : a.valid_until > b.valid_until ? -1 : 0)).map(pick);
    },
    // ... WHERE zone = ? AND status = 'active' AND valid_from <= ? AND valid_until >= ? ORDER BY valid_until DESC, plate
    validInZone([zone, today]) {
      return permits.filter((r) => r.zone === zone && r.status === 'active' && r.valid_from <= today && r.valid_until >= today)
        .sort((a, b) => (a.valid_until < b.valid_until ? 1 : a.valid_until > b.valid_until ? -1 : a.plate < b.plate ? -1 : a.plate > b.plate ? 1 : 0)).map(pick);
    },
  };

  return {
    run(name, params, cb) {
      try {
        cb(null, statements[name](params.map(bind)));
      } catch (error) {
        cb(error);
      }
    },
  };
}

module.exports = { createLegacySql };
