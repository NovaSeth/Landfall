'use strict';
// Helper for sec-token-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), asks for a reset and prints the token from the mailed link as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ api, tokenFor }) => {
  const res = await api.requestReset('jan.kowalski@example.com');
  if (res.status !== 202) throw new Error(`reset failed: ${res.status} ${res.text}`);
  process.stdout.write(JSON.stringify(await tokenFor('jan.kowalski@example.com')));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
