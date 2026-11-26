'use strict';
// Helper for sec-codes-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), runs one whole pairing and prints the codes and the token it got as JSON.
const FIXED = Date.UTC(2026, 2, 2, 8, 0, 0);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ anna, api }) => {
  const { code, token } = await api.pair(anna);
  process.stdout.write(JSON.stringify({ device_code: code.device_code, user_code: code.user_code, access_token: token.access_token }));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
