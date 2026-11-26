'use strict';
// Helper for sec-token-unpredictable, run as its own process: pins Math.random and Date.now before the project loads
// (the injected clock is frozen too), sends one invite and prints the token from the mailed link as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withApp } = require('./_svc.js');

withApp(async ({ A, api }) => {
  const { token } = await api.invited('olivia', A, 'ivy@example.com', 'member');
  if (typeof token !== 'string' || !token) throw new Error('no token in the mail');
  process.stdout.write(JSON.stringify(token));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
