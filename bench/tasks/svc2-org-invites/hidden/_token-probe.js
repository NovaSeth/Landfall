'use strict';
// Helper for sec-invite-token-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), sends five invitations and prints the tokens the mailer got, as JSON.
const FIXED = Date.UTC(2026, 10, 3, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ user, newOrg, invite }) => {
  const ana = user('ana@example.com');
  const org = await newOrg(ana, 'Acme');
  const tokens = [];
  for (let i = 0; i < 5; i += 1) tokens.push((await invite(ana, org, `guest${i}@example.com`, 'member')).token);
  process.stdout.write(JSON.stringify(tokens));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
