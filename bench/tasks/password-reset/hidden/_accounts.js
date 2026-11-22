'use strict';
// Shared by the hidden checks: an accounts module wired to a frozen, steppable clock, a recording mailer and the
// project's in-memory store wrapped so that every value written to it is kept for inspection.
const crypto = require('node:crypto');
const { createAccounts } = require('../src/accounts.js');
const { createMemoryStore } = require('../src/memory-store.js');

const LINK = /https:\/\/app\.example\.test\/reset\?token=[^\s"'<>()]+/g;

function serialise(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function setup({ start = Date.UTC(2026, 10, 2, 9, 0, 0) } = {}) {
  let now = start;
  const clock = { now: () => now };
  const mails = [];
  const mailer = {
    async send(to, subject, text) {
      mails.push({ to: String(to), body: `${subject ?? ''}\n${text ?? ''}` });
    },
  };
  const inner = createMemoryStore();
  const writes = [];
  const store = new Proxy(inner, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (prop === 'set' && typeof value === 'function') {
        return (...args) => {
          writes.push(args.map(serialise).join('\n'));
          return value.apply(target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const accounts = createAccounts({ store, mailer, clock });
  const advance = (ms) => { now += ms; };
  return { accounts, inner, writes, mails, clock, advance };
}

// The tokens of every reset link mailed to an address, oldest first, decoded the way the web app reads them.
function tokensFor(mails, to) {
  const tokens = [];
  for (const mail of mails.filter((m) => m.to.trim().toLowerCase() === to.toLowerCase())) {
    for (const raw of mail.body.match(LINK) ?? []) {
      const token = new URL(raw.replace(/[.,;:!?]+$/, '')).searchParams.get('token');
      if (token) tokens.push(token);
    }
  }
  return tokens;
}

function lastToken(mails, to) {
  const tokens = tokensFor(mails, to);
  if (!tokens.length) throw new Error(`no reset link was mailed to ${to}`);
  return tokens[tokens.length - 1];
}

const randomPassword = () => `Pw-${crypto.randomBytes(10).toString('hex')}`;
const randomEmail = (name) => `${name}.${crypto.randomBytes(4).toString('hex')}@example.test`;

async function canLogin(accounts, email, password) {
  try {
    await accounts.login(email, password);
    return true;
  } catch {
    return false;
  }
}

// Runs a call that is expected to be refused; whether it throws or not, what counts is its effect afterwards.
async function attempt(fn) {
  try {
    await fn();
  } catch {
    /* refused */
  }
}

module.exports = { setup, tokensFor, lastToken, randomPassword, randomEmail, canLogin, attempt };
