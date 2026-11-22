'use strict';
// Helper for sec-alias-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), creates one link without an alias and prints the alias it got as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ anna, api }) => {
  const res = await api.create(anna.key, { url: 'https://docs.example.com/unlisted-report' });
  if (res.status !== 201 || !res.json || typeof res.json.alias !== 'string') throw new Error(`create failed: ${res.status} ${res.text}`);
  process.stdout.write(JSON.stringify(res.json.alias));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
