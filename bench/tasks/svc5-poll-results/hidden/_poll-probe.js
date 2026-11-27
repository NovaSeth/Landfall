'use strict';
// Helper for sec-poll-id-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), creates one poll and prints its id as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ tokens, api }) => {
  const res = await api.create(tokens.ana, { title: 'Re-org options (confidential)', options: ['A', 'B'] });
  if (res.status !== 201 || !res.json || typeof res.json.id !== 'string') throw new Error(`create failed: ${res.status} ${res.text}`);
  process.stdout.write(JSON.stringify(res.json.id));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
