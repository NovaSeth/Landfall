'use strict';
// Helper for sec-link-token-entropy, run as its own process: pins Math.random and Date.now before the project loads,
// keeps the injected clock frozen, uploads one file, creates two share links and prints their tokens as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withApp } = require('./_app.js');

withApp(async ({ alice, upload, share }) => {
  const up = await upload(alice, 'shared.txt', 'shared content');
  if (up.status !== 201) throw new Error(`upload failed: ${up.status} ${up.text}`);
  const tokens = [];
  for (let i = 0; i < 2; i += 1) {
    const res = await share(alice, up.json.id, 60);
    if (!res.json || typeof res.json.token !== 'string') throw new Error(`creating a link failed: ${res.status} ${res.text}`);
    tokens.push(res.json.token);
  }
  process.stdout.write(JSON.stringify(tokens));
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
