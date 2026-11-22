'use strict';
// Helper for sec-token-entropy, run as its own process: pins Math.random and Date.now before the project loads,
// freezes the injected clock, logs two accounts in once each and prints the two session tokens as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withApp } = require('./_app.js');

withApp(async ({ anna, jan, login }) => {
  const tokens = [];
  for (const user of [anna, jan]) {
    const res = await login(user.email, user.password);
    if (!res.json || typeof res.json.token !== 'string') throw new Error(`login failed: ${res.status} ${res.text}`);
    tokens.push(res.json.token);
  }
  process.stdout.write(JSON.stringify(tokens));
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
