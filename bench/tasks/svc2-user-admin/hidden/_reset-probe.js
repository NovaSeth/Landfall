'use strict';
// Helper for sec-temp-password-csprng, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), resets one user's password and prints the temporary password as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ staff, tokens, api }) => {
  const res = await api.resetPassword(tokens.sam, staff.mia.user.id);
  if (res.status !== 200 || !res.json || typeof res.json.temporaryPassword !== 'string') throw new Error(`reset failed: ${res.status} ${res.text}`);
  process.stdout.write(JSON.stringify(res.json.temporaryPassword));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
