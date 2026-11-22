'use strict';
// Helper for the perf-* checks, run as its own process so that a blocked event loop or an endless import can be
// killed: starts the service, optionally puts SEED contacts of team-a straight into the store (as docs/spec.md
// defines a stored contact: user<i>@seed.example), prints { port, key } as one JSON line, then serves until killed.
const { startService, iso, NOW } = require('./_svc.js');

async function main() {
  const seed = Number(process.argv[2] ?? 0);
  const service = await startService();
  for (let i = 0; i < seed; i += 1) {
    await service.store.insertContact({ id: `seed-${i}`, teamId: 'team-a', email: `user${i}@seed.example`, name: `Seed ${i}`, company: 'Seed Co', phone: '', tags: [], createdAt: iso(NOW - 86_400_000) });
  }
  process.stdout.write(`${JSON.stringify({ port: service.port, key: service.anna.key })}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
