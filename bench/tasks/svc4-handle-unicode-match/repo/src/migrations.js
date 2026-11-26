'use strict';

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
