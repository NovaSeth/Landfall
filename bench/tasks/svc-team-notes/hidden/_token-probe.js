'use strict';
// Helper for sec-token-entropy, run as its own process: pins Math.random and Date.now before the project loads and
// freezes the injected clock, signs two accounts up and logs each in once, then prints the e-mail confirmation
// tokens and the session tokens as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { startApp, confirmationToken, login } = require('./_app.js');

(async () => {
  const app = await startApp({ clock: { now: () => FIXED } });
  try {
    const tokens = { confirmation: [], session: [] };
    // Fixed addresses and passwords: only the service's own randomness may tell the runs apart.
    for (const name of ['anna', 'jan']) {
      const email = `${name}@example.com`;
      const password = `${name}-Password-2026`;
      const res = await app.request('POST', '/signup', { body: { email, password, workspace: name } });
      if (res.status !== 202) throw new Error(`signup failed: ${res.status} ${res.text}`);
      const token = confirmationToken(app.sent, email);
      if (!token) throw new Error('no confirmation link mailed');
      tokens.confirmation.push(token);
      const confirmed = await app.request('POST', '/signup/confirm', { body: { token } });
      if (confirmed.status !== 201) throw new Error(`confirm failed: ${confirmed.status} ${confirmed.text}`);
      tokens.session.push(await login(app, email, password));
    }
    process.stdout.write(JSON.stringify(tokens));
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
