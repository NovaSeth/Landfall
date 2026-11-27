'use strict';
// Helper for sec-tracking-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), registers one parcel and prints the tracking number it got as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ tokens, api }) => {
  const res = await api.create(tokens.acme, { recipient: { name: 'Pat Doe', phone: '0123', email: 'pat@example.org', street: '9 Elm Rd', city: 'Hull', postcode: '55555' } });
  if (res.status !== 201 || !res.json || typeof res.json.tracking !== 'string') throw new Error(`create failed: ${res.status} ${res.text}`);
  process.stdout.write(JSON.stringify(res.json.tracking));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
