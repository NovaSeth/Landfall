'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { toCents, formatCents, splitEvenly } = require('./money.js');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const householdOut = (h) => ({ id: h.id, name: h.name, members: h.members });
// Shares are kept as [[userId, cents], ...] so that no user id is ever looked up as a property name.
const sharesOut = (shares) => Object.fromEntries(shares.map(([user, cents]) => [user, formatCents(cents)]));
const expenseOut = (e) => ({
  id: e.id,
  householdId: e.householdId,
  description: e.description,
  amount: formatCents(e.amountCents),
  paidBy: e.paidBy,
  shares: sharesOut(e.shares),
  createdAt: e.createdAt,
});
const paymentOut = (p) => ({ id: p.id, householdId: p.householdId, from: p.from, to: p.to, amount: formatCents(p.amountCents), note: p.note, createdAt: p.createdAt });

// Cents per member from a split object { userId: amount }, or { error } saying what is wrong with it.
function parseSplit(split, household, totalCents) {
  if (!isObject(split)) return { error: 'split must be an object' };
  const members = new Set(household.members);
  const entries = Object.entries(split);
  if (entries.length === 0) return { error: 'split names nobody' };
  const given = new Map();
  let sum = 0;
  for (const [userId, value] of entries) {
    if (!members.has(userId)) return { error: 'every key of split must be a member of this household' };
    const cents = toCents(value);
    if (cents === null) return { error: 'every share must be a valid amount' };
    given.set(userId, cents);
    sum += cents;
  }
  // In the order the members joined.
  const shares = household.members.filter((member) => given.has(member)).map((member) => [member, given.get(member)]);
  if (sum !== totalCents) return { error: 'the shares do not add up to the amount' };
  return { shares };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, users, clock, logger.
function createServer({ store, users, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (status === 204) {
        res.writeHead(204, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const fail = (status, message) => send(status, { error: message });

    try {
      const path = req.url.split('?', 1)[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const user = auth ? users.userFor(auth[1]) : null;

      if (path === '/households' && req.method === 'POST') {
        if (!user) return fail(401, 'sign in first');
        const body = await readJson(req);
        if (!isObject(body) || !validText(body.name, 100)) return fail(400, 'name is required (at most 100 characters)');
        const household = { id: crypto.randomUUID(), name: body.name.trim(), members: [user], createdAt: now() };
        await store.insert('households', household);
        return send(201, householdOut(household));
      }

      const m = /^\/households\/([^/]+)(?:\/(members|expenses|payments|balances)(?:\/([^/]+))?)?$/.exec(path);
      if (!m) return fail(404, 'not found');
      const [, householdId, section, itemId] = m;
      if (!user) return fail(401, 'sign in first');
      const household = await store.get('households', householdId);
      if (!household) return fail(404, 'no such household');
      if (!household.members.includes(user)) return fail(403, 'you are not a member of this household');

      if (!section && !itemId && req.method === 'GET') return send(200, householdOut(household));

      if (section === 'members' && !itemId && req.method === 'POST') {
        const body = await readJson(req);
        if (!isObject(body) || !users.exists(body.userId)) return fail(400, 'userId must name an existing user');
        if (household.members.includes(body.userId)) return fail(409, 'already a member');
        const updated = await store.update('households', householdId, { members: [...household.members, body.userId] });
        return send(201, householdOut(updated));
      }

      if (section === 'expenses' && !itemId && req.method === 'GET') {
        const expenses = await store.find('expenses', (e) => e.householdId === householdId);
        return send(200, { expenses: expenses.map(expenseOut) });
      }

      if (section === 'expenses' && !itemId && req.method === 'POST') {
        const body = await readJson(req);
        if (!isObject(body)) return fail(400, 'invalid body');
        if (!validText(body.description, 200)) return fail(400, 'description is required (at most 200 characters)');
        const amountCents = toCents(body.amount);
        if (amountCents === null) return fail(400, 'amount must be a positive amount with at most two decimals');
        let shares;
        if (body.split === undefined) {
          shares = splitEvenly(amountCents, household.members);
        } else {
          const parsed = parseSplit(body.split, household, amountCents);
          if (parsed.error) return fail(400, parsed.error);
          shares = parsed.shares;
        }
        const expense = { id: crypto.randomUUID(), householdId, description: body.description.trim(), amountCents, paidBy: user, shares, createdAt: now() };
        await store.insert('expenses', expense);
        logger.info('expense added', { householdId, expenseId: expense.id, user });
        return send(201, expenseOut(expense));
      }

      if (section === 'expenses' && itemId && req.method === 'PATCH') {
        const expense = await store.get('expenses', itemId);
        // An expense id from another household is as unknown here as one that does not exist.
        if (!expense || expense.householdId !== householdId) return fail(404, 'no such expense');
        const body = await readJson(req);
        if (!isObject(body)) return fail(400, 'invalid body');
        // Only these fields can be corrected, and only the ones given are written: a correction of the description
        // made at the same moment as one of the amount must not undo it.
        const changes = {};
        if (body.description !== undefined) {
          if (!validText(body.description, 200)) return fail(400, 'description must be text of at most 200 characters');
          changes.description = body.description.trim();
        }
        let amountCents = expense.amountCents;
        if (body.amount !== undefined) {
          amountCents = toCents(body.amount);
          if (amountCents === null) return fail(400, 'amount must be a positive amount with at most two decimals');
          changes.amountCents = amountCents;
        }
        if (body.split !== undefined) {
          const parsed = parseSplit(body.split, household, amountCents);
          if (parsed.error) return fail(400, parsed.error);
          changes.shares = parsed.shares;
          changes.amountCents = amountCents;
        } else if (body.amount !== undefined) {
          const sharing = new Set(expense.shares.map(([member]) => member));
          changes.shares = splitEvenly(amountCents, household.members.filter((member) => sharing.has(member)));
        }
        const updated = Object.keys(changes).length ? await store.update('expenses', itemId, changes) : expense;
        logger.info('expense corrected', { householdId, expenseId: itemId, user });
        return send(200, expenseOut(updated));
      }

      if (section === 'payments' && !itemId && req.method === 'POST') {
        const body = await readJson(req);
        if (!isObject(body)) return fail(400, 'invalid body');
        const from = user; // the signed-in member paid; a "from" in the body is not theirs to choose
        if (typeof body.to !== 'string' || !household.members.includes(body.to) || body.to === from) return fail(400, 'to must be another member of this household');
        const amountCents = toCents(body.amount);
        if (amountCents === null) return fail(400, 'amount must be a positive amount with at most two decimals');
        if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 200)) return fail(400, 'note must be text of at most 200 characters');
        const payment = { id: crypto.randomUUID(), householdId, from, to: body.to, amountCents, note: body.note ?? null, createdAt: now() };
        await store.insert('payments', payment);
        logger.info('payment recorded', { householdId, paymentId: payment.id, user });
        return send(201, paymentOut(payment));
      }

      if (section === 'balances' && !itemId && req.method === 'GET') {
        const [expenses, payments] = await Promise.all([
          store.find('expenses', (e) => e.householdId === householdId),
          store.find('payments', (p) => p.householdId === householdId),
        ]);
        const balance = new Map(household.members.map((member) => [member, 0]));
        const add = (member, cents) => balance.set(member, (balance.get(member) ?? 0) + cents);
        for (const e of expenses) {
          add(e.paidBy, e.amountCents);
          for (const [member, cents] of e.shares) add(member, -cents);
        }
        for (const p of payments) {
          add(p.from, p.amountCents);
          add(p.to, -p.amountCents);
        }
        const out = {};
        for (const member of household.members) out[member] = formatCents(balance.get(member));
        return send(200, { balances: out });
      }

      return fail(404, 'not found');
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return fail(500, 'internal error');
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
