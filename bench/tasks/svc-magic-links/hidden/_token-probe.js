'use strict';
// Helper for sec-token-entropy, run as its own process: pins Math.random and Date.now before the project loads,
// keeps the injected clock frozen, signs two accounts in once each and prints the sign-in tokens, the session tokens
// and an address-confirmation token as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withApp } = require('./_app.js');

withApp(async ({ anna, jan, api, linkFor, mails, nextToken }) => {
  const tokens = [];
  for (const user of [anna, jan]) {
    const link = await linkFor(user.email);
    const res = await api.confirm(link);
    if (!res.json || typeof res.json.token !== 'string') throw new Error(`sign-in failed: ${res.status} ${res.text}`);
    tokens.push(link, res.json.token);
  }
  const from = mails.length;
  await api.changeEmail(tokens[1], 'anna.nowa@example.pl');
  const change = await nextToken(from, 'anna.nowa@example.pl', '/account/email/confirm');
  if (change) tokens.push(change);
  process.stdout.write(JSON.stringify(tokens));
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
