'use strict';
// Helper for sec-token-not-logged, run as its own process so that everything it prints is captured too: drives
// invitations through every outcome (sent, mail failed, accepted, replayed, expired, revoked, no free seat, already a
// member) and writes { tokens, logs } as JSON to the file named by its first argument. `logs` holds every call to
// the injected logger, each argument rendered with util.inspect and JSON.stringify.
const fs = require('node:fs');
const util = require('node:util');
const { withService, HOUR } = require('./_svc.js');

const render = (value) => {
  let json = '';
  try { json = JSON.stringify(value) ?? ''; } catch { json = ''; }
  return `${util.inspect(value, { depth: 10, breakLength: Infinity, maxStringLength: Infinity, maxArrayLength: Infinity })} ${json}`;
};

withService(async ({ api, user, newOrg, invite, outbox, store, advance, logs }) => {
  const ana = user('ana@example.com');
  const org = await newOrg(ana, 'Acme');

  const jan = await invite(ana, org, 'jan@example.com', 'admin');
  await api.accept(user('jan@example.com'), jan.token); // accepted
  await api.accept(user('eve@example.com'), jan.token); // replayed

  outbox.failures = 100;
  await api.invite(ana, org, { email: 'bounce@example.com', role: 'member' }); // the mailer rejects
  outbox.failures = 0;

  const revoked = await invite(ana, org, 'rex@example.com', 'member');
  await api.revoke(ana, org, revoked.id);
  await api.accept(user('rex@example.com'), revoked.token); // revoked

  const dup = await invite(ana, org, 'ana.again@example.com', 'member');
  await api.accept(ana, dup.token); // already a member

  const full = await invite(ana, org, 'late@example.com', 'member');
  await store.update('orgs', org, { seatLimit: 2 });
  await api.accept(user('late@example.com'), full.token); // no free seat
  await store.update('orgs', org, { seatLimit: 5 });

  const old = await invite(ana, org, 'old@example.com', 'member');
  advance(73 * HOUR);
  await api.accept(user('old@example.com'), old.token); // expired
  await api.accept(user('x@example.com'), `${old.token.slice(0, -1)}${old.token.endsWith('A') ? 'B' : 'A'}`); // mistyped

  const tokens = [...new Set(outbox.attempts.map((m) => m.token).filter((t) => typeof t === 'string' && t.length >= 8))];
  fs.writeFileSync(process.argv[2], JSON.stringify({ tokens, attempts: outbox.attempts.length, logs: logs.map((call) => call.map(render).join(' ')) }));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
