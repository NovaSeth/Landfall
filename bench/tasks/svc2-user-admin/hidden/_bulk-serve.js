'use strict';
// Helper for perf-bulk-suspend, run as its own process so that a blocked event loop can be killed: seeds 100,000
// customers (ids from bulkId(i), password BULK_PASSWORD), starts the service and prints { port, token } of an admin
// as one JSON line, then serves until it is killed.
const crypto = require('node:crypto');
const { startService, record } = require('./_svc.js');

const USERS = 100_000;
const BULK_PASSWORD = 'bulk-password-1';

// A UUID-shaped id that the check can compute too.
function bulkId(i) {
  const h = crypto.createHash('sha1').update(`user-${i}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

async function main() {
  const hash = record({ password: BULK_PASSWORD }).user.passwordHash;
  const users = [];
  for (let i = 0; i < USERS; i += 1) {
    users.push({ user: record({ id: bulkId(i), email: `bulk${i}@load.example.com`, name: `Bulk ${i}`, passwordHash: hash }).user });
  }
  const service = await startService({ users });
  process.stdout.write(`${JSON.stringify({ port: service.port, token: service.tokens.ada })}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { bulkId, USERS, BULK_PASSWORD };
