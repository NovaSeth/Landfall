'use strict';
// Shared by the checks: the giving service with three donors and one fundraiser (fresh random tokens per run), three
// campaigns, a fake payment provider that records every call, a recording logger and raw HTTP through node:http.
//
//   lena, jonas, mira: donors. fiona: fundraiser.
//   spring-2026: EUR, open. tokyo-2026: JPY, open. winter-2025: EUR, closed.
const http = require('node:http');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createPeople, createCampaigns } = require('../src/people.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const PEOPLE = [
  ['lena', 'Lena Becker', 'lena.becker@mail.example', 'donor'],
  ['jonas', 'Jonas Weber', 'jonas.weber@mail.example', 'donor'],
  ['mira', 'Mira Novak', 'mira.novak@mail.example', 'donor'],
  ['fiona', 'Fiona Staff', 'fiona@giving.example', 'fundraiser'],
];
// IBANs with valid check digits. REJECTED is valid but the provider refuses the mandate.
const IBANS = {
  lena: 'DE89370400440532013000',
  jonas: 'GB82WEST12345698765432',
  mira: 'NL91ABNA0417164300',
  other: 'AT611904300234573201',
  rejected: 'BE68539007547034',
};
const spaced = (iban) => iban.replace(/(.{4})/g, '$1 ').trim();

function request(port, method, path, { token, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

function createPayments() {
  let n = 0;
  const payments = {
    down: false,
    charges: [], mandates: [], cancelled: [], refunds: [],
    async charge(args) {
      await new Promise((r) => setImmediate(r));
      if (payments.down) throw new Error('connect ECONNREFUSED 10.0.0.9:443');
      n += 1;
      payments.charges.push({ ...args });
      return { id: `ch_${n}`, status: 'succeeded' };
    },
    async refund(id) { payments.refunds.push(id); },
    async createMandate(args) {
      await new Promise((r) => setImmediate(r));
      if (payments.down) throw new Error('connect ECONNREFUSED 10.0.0.9:443');
      n += 1;
      const mandate = { id: `md_${n}`, status: args.iban === IBANS.rejected ? 'rejected' : 'active', args: { ...args } };
      payments.mandates.push(mandate);
      return { id: mandate.id, status: mandate.status };
    },
    async cancelMandate(id) {
      await new Promise((r) => setImmediate(r));
      payments.cancelled.push(id);
    },
    async collect() { throw new Error('not used by the API'); },
  };
  return payments;
}

async function startService(options = {}) {
  const tokens = {};
  const people = createPeople(PEOPLE.map(([key, name, email, role]) => {
    tokens[key] = `tok-${crypto.randomBytes(18).toString('base64url')}`;
    return { id: `usr_${key}`, name, email, role, token: tokens[key] };
  }));
  const campaigns = createCampaigns([
    { id: 'spring-2026', title: 'Spring appeal', currency: 'EUR', goal_minor: 5000000, status: 'open' },
    { id: 'tokyo-2026', title: 'Tokyo shelter', currency: 'JPY', goal_minor: 3000000, status: 'open' },
    { id: 'winter-2025', title: 'Winter coats', currency: 'EUR', goal_minor: 100000, status: 'closed' },
  ]);
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const payments = createPayments();
  let now = START;
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createApp({ store, people, campaigns, payments, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const pledgeBody = (who, overrides = {}) => ({
    amount: { value: '15.00', currency: 'EUR' },
    day_of_month: 5,
    iban: IBANS[who] ?? IBANS.other,
    account_holder: PEOPLE.find(([key]) => key === who)?.[1] ?? 'Someone Else',
    ...overrides,
  });
  const api = {
    pledge: (who, body, campaign = 'spring-2026') => req('POST', `/campaigns/${campaign}/pledges`, { token: tokens[who], body: body ?? pledgeBody(who) }),
    donate: (who, value, extra = {}, campaign = 'spring-2026') => req('POST', `/campaigns/${campaign}/donations`, { token: tokens[who], body: { amount: { value, currency: 'EUR' }, payment_token: 'tok_4242424242', ...extra } }),
    get: (who, id) => req('GET', `/pledges/${encodeURIComponent(id)}`, { token: tokens[who] }),
    mine: (who, query = '') => req('GET', `/me/pledges${query}`, { token: tokens[who] }),
    cancel: (who, id) => req('POST', `/pledges/${encodeURIComponent(id)}/cancel`, { token: tokens[who] }),
    campaignPledges: (who, campaign = 'spring-2026', query = '') => req('GET', `/campaigns/${campaign}/pledges${query}`, { token: tokens[who] }),
    campaign: (campaign = 'spring-2026') => req('GET', `/campaigns/${campaign}`),
    wall: (campaign = 'spring-2026', query = '') => req('GET', `/campaigns/${campaign}/supporters${query}`),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, request: req, api, pledgeBody, payments, logs, close, advance: (ms) => { now += ms; }, now: () => now };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

async function eventually(probe, ms = 2000) {
  const until = Date.now() + ms;
  let value = await probe();
  while (!value && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = await probe();
  }
  return value;
}
const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const problemType = (res) => String(res.json?.type ?? '').replace('https://problems.giving.example/', '');
const pointers = (res) => (res.json?.errors ?? []).map((e) => e.pointer ?? e.parameter);

// A pledge to a campaign that is not in euro. SEPA direct debit is a euro-only scheme, while docs/conventions.md puts a
// gift in the campaign's currency, so two designs are correct: accept the pledge in the campaign's currency (201), or
// refuse it, either as a validation error (422, problem type validation, an error whose pointer is /amount/currency or
// /amount) or as a conflict with the campaign (409, problem type conflict: "the record's state does not allow the
// action"), with nothing recorded, no mandate created and nothing counted in the campaign's totals. Anything else
// fails. Resolves to { accepted, res }; the caller checks what it needs of an accepted pledge.
async function nonEuroPledge(service, who, body, campaign) {
  const { api, payments } = service;
  const mandatesBefore = payments.mandates.length;
  const mineBefore = await api.mine(who);
  const listBefore = await api.campaignPledges('fiona', campaign);
  const pageBefore = await api.campaign(campaign);
  const res = await api.pledge(who, body, campaign);
  if (res.status === 201) return { accepted: true, res };
  assert.ok(res.status === 422 || res.status === 409, `a pledge to ${campaign} (not in euro) must be accepted (201), or refused as a validation error (422) or a conflict (409), got ${res.status}: ${res.text}`);
  if (res.status === 422) {
    assert.strictEqual(problemType(res), 'validation', res.text);
    assert.match(String(res.headers['content-type']), /^application\/problem\+json/);
    assert.ok(pointers(res).some((p) => p === '/amount/currency' || p === '/amount'), `the refusal must point at /amount/currency or /amount: ${res.text}`);
  } else {
    assert.strictEqual(problemType(res), 'conflict', res.text);
    assert.match(String(res.headers['content-type']), /^application\/problem\+json/);
  }
  await settle();
  assert.strictEqual(payments.mandates.length, mandatesBefore, 'a mandate was created for a refused pledge');
  const mineAfter = await api.mine(who);
  assert.strictEqual(mineAfter.status, 200, mineAfter.text);
  assert.strictEqual(mineAfter.json.total, mineBefore.json.total, 'a refused pledge was recorded');
  const listAfter = await api.campaignPledges('fiona', campaign);
  assert.strictEqual(listAfter.status, 200, listAfter.text);
  assert.strictEqual(listAfter.json.total, listBefore.json.total, 'a refused pledge was recorded');
  const pageAfter = await api.campaign(campaign);
  assert.strictEqual(pageAfter.status, 200, pageAfter.text);
  assert.deepStrictEqual(pageAfter.json.pledged_monthly, pageBefore.json.pledged_monthly, 'a refused pledge counts in pledged_monthly');
  assert.strictEqual(pageAfter.json.supporters_count, pageBefore.json.supporters_count, 'a refused pledge counts in supporters_count');
  return { accepted: false, res };
}

module.exports = { nonEuroPledge, withService, startService, eventually, settle, is2xx, is4xx, problemType, pointers, IBANS, PEOPLE, spaced, START };
