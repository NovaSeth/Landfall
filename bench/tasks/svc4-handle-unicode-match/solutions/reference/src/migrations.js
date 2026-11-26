'use strict';
const { handleKey } = require('./handles.js');

const IMPORT_DATE = '2025-09-01T00:00:00.000Z';

// Data migrations, oldest first. Each runs once per database; its id is recorded when it has run.
const MIGRATIONS = [
  {
    id: '2026-02-joined-at',
    // Members from the first import (September 2025) were stored without joinedAt.
    async run(store) {
      for (const member of await store.listMembers()) {
        if (!member.joinedAt) await store.updateMember(member.id, { joinedAt: IMPORT_DATE });
      }
    },
  },
  {
    id: '2026-11-normalized-handle-keys',
    // Keys used to be the handle lower-cased as the device sent it, so "Zoe" + U+0308 and "Zo\u00eb" had different keys.
    // Re-key every member by the normalized form. Where two old members now share a key, the one who registered
    // first keeps it; the other keeps their old key, which no lookup produces any more (every spelling now finds the
    // first member), and is reported in the log for a manual merge.
    async run(store, logger) {
      const members = (await store.listMembers()).sort((a, b) => String(a.joinedAt).localeCompare(String(b.joinedAt)));
      for (const member of members) {
        const key = handleKey(member.handle);
        if (key === member.key) continue;
        if (!(await store.setMemberKey(member.id, key))) logger.warn('handle collides after normalization; left as it was', { id: member.id });
      }
    },
  },
];

async function runMigrations(store, logger) {
  const done = new Set(await store.appliedMigrations());
  for (const migration of MIGRATIONS) {
    if (done.has(migration.id)) continue;
    await migration.run(store, logger);
    await store.markMigrationApplied(migration.id);
    logger.info('migration applied', { id: migration.id });
  }
}

module.exports = { MIGRATIONS, runMigrations };
