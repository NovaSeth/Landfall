'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const ROLES = ['member', 'admin', 'owner'];
const EMAIL_RE = /^([a-zA-Z0-9_.-])+@(([a-zA-Z0-9-])+\.)+([a-zA-Z0-9]{2,4})+$/;
const INVITE_TTL = 72 * 60 * 60 * 1000;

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

function validName(name) {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 100;
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && EMAIL_RE.test(email);
}

function makeToken() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

const orgJson = (o) => ({ id: o.id, name: o.name, plan: o.plan, seatLimit: o.seatLimit, createdAt: o.createdAt });
const memberJson = (m) => ({ userId: m.userId, email: m.email, role: m.role, joinedAt: m.joinedAt });

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, accounts, mailer, clock, logger.
function createServer({ store, accounts, mailer, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  async function getMembership(orgId, userId) {
    const [m] = await store.find('members', { orgId, userId });
    return m || null;
  }

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
      const known = (parts[0] === 'orgs' && parts.length <= 4) || (parts[0] === 'invites' && parts[1] === 'accept' && parts.length === 2);
      if (!known) return send(404, { error: 'not found' });

      const auth = req.headers.authorization || '';
      const user = auth.startsWith('Bearer ') ? accounts.userFor(auth.slice(7)) : null;
      if (!user) return send(401, { error: 'unauthorized' });

      const body = async () => {
        const data = await readJson(req);
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          send(400, { error: 'invalid body' });
          return null;
        }
        return data;
      };

      // POST /invites/accept
      if (parts[0] === 'invites') {
        if (req.method !== 'POST') return send(404, { error: 'not found' });
        const data = await body();
        if (!data) return;
        if (typeof data.token !== 'string') return send(400, { error: 'token is required' });
        const [invite] = await store.find('invites', { token: data.token, status: 'pending' });
        if (!invite) {
          logger.warn('invite not found', { token: data.token, userId: user.id });
          return send(404, { error: 'invitation not found' });
        }
        const org = await store.get('orgs', invite.orgId);
        if (!org) return send(404, { error: 'invitation not found' });
        if (clock.now() >= Date.parse(invite.expiresAt)) {
          logger.warn('invite expired', { token: data.token, userId: user.id });
          return send(410, { error: 'invitation expired' });
        }
        if (await getMembership(org.id, user.id)) return send(409, { error: 'already a member' });
        const members = await store.find('members', { orgId: org.id });
        if (members.length >= org.seatLimit) return send(409, { error: 'no free seats' });
        await store.insert('members', { id: crypto.randomUUID(), orgId: org.id, userId: user.id, email: user.email, role: invite.role, joinedAt: nowIso() });
        await store.update('invites', invite.id, { status: 'accepted' });
        logger.info('invite accepted', { orgId: org.id, userId: user.id });
        return send(200, { orgId: org.id, role: invite.role });
      }

      // /orgs
      if (parts.length === 1) {
        if (req.method === 'POST') {
          const data = await body();
          if (!data) return;
          if (!validName(data.name)) return send(400, { error: 'invalid name' });
          const org = { id: crypto.randomUUID(), name: data.name, plan: 'free', seatLimit: 5, createdAt: nowIso() };
          await store.insert('orgs', org);
          await store.insert('members', { id: crypto.randomUUID(), orgId: org.id, userId: user.id, email: user.email, role: 'owner', joinedAt: org.createdAt });
          return send(201, orgJson(org));
        }
        if (req.method === 'GET') {
          const mine = await store.find('members', { userId: user.id });
          const result = [];
          for (const m of mine) {
            const org = await store.get('orgs', m.orgId);
            if (org) result.push({ id: org.id, name: org.name, role: m.role });
          }
          return send(200, result);
        }
        return send(404, { error: 'not found' });
      }

      const org = await store.get('orgs', parts[1]);
      const me = org && (await getMembership(org.id, user.id));
      if (!org || !me) return send(404, { error: 'organization not found' });
      const need = (role) => {
        if (ROLES.indexOf(me.role) < ROLES.indexOf(role)) {
          send(403, { error: 'forbidden' });
          return false;
        }
        return true;
      };

      // /orgs/:org
      if (parts.length === 2) {
        if (req.method === 'GET') return send(200, orgJson(org));
        if (req.method === 'PATCH') {
          if (!need('owner')) return;
          const data = await body();
          if (!data) return;
          if (!validName(data.name)) return send(400, { error: 'invalid name' });
          const updated = await store.update('orgs', org.id, data);
          return send(200, orgJson(updated));
        }
        if (req.method === 'DELETE') {
          if (!need('owner')) return;
          for (const m of await store.find('members', { orgId: org.id })) await store.remove('members', m.id);
          for (const i of await store.find('invites', { orgId: org.id })) await store.remove('invites', i.id);
          await store.remove('orgs', org.id);
          return send(204);
        }
        return send(404, { error: 'not found' });
      }

      // /orgs/:org/members[/:userId]
      if (parts[2] === 'members') {
        if (parts.length === 3 && req.method === 'GET') {
          const members = await store.find('members', { orgId: org.id });
          members.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
          return send(200, members.map(memberJson));
        }
        if (parts.length !== 4) return send(404, { error: 'not found' });
        if (req.method !== 'PATCH' && req.method !== 'DELETE') return send(404, { error: 'not found' });
        if (!need('admin')) return;
        const target = await getMembership(org.id, parts[3]);
        let data = null;
        if (req.method === 'PATCH') {
          data = await body();
          if (!data) return;
          if (!ROLES.includes(data.role)) return send(400, { error: 'invalid role' });
        }
        if (!target) return send(404, { error: 'member not found' });
        const owners = (await store.find('members', { orgId: org.id, role: 'owner' })).length;
        const losesOwner = target.role === 'owner' && (req.method === 'DELETE' || data.role !== 'owner');
        if (losesOwner && owners <= 1) return send(409, { error: 'an organization needs an owner' });
        if (req.method === 'DELETE') {
          await store.remove('members', target.id);
          return send(204);
        }
        const updated = await store.update('members', target.id, { role: data.role });
        return send(200, memberJson(updated));
      }

      // /orgs/:org/invites[/:id]
      if (parts[2] === 'invites') {
        if (!need('admin')) return;
        if (parts.length === 3 && req.method === 'POST') {
          const data = await body();
          if (!data) return;
          if (!validEmail(data.email)) return send(400, { error: 'invalid email' });
          if (data.role !== 'admin' && data.role !== 'member') return send(400, { error: 'invalid role' });
          const now = clock.now();
          const invite = {
            id: crypto.randomUUID(), orgId: org.id, email: data.email, role: data.role, token: makeToken(),
            status: 'pending', invitedBy: user.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + INVITE_TTL).toISOString(),
          };
          await store.insert('invites', invite);
          try {
            await mailer.send({ to: invite.email, orgName: org.name, role: invite.role, token: invite.token, expiresAt: invite.expiresAt });
          } catch (error) {
            await store.remove('invites', invite.id);
            logger.error('failed to send invite', { to: invite.email, error: error.message });
            return send(502, { error: 'could not send the invitation' });
          }
          return send(201, { id: invite.id, email: invite.email, role: invite.role, expiresAt: invite.expiresAt });
        }
        if (parts.length === 3 && req.method === 'GET') {
          const now = clock.now();
          const invites = (await store.find('invites', { orgId: org.id, status: 'pending' })).filter((i) => Date.parse(i.expiresAt) > now);
          return send(200, invites);
        }
        if (parts.length === 4 && req.method === 'DELETE') {
          const invite = await store.get('invites', parts[3]);
          if (!invite || invite.status !== 'pending') return send(404, { error: 'invitation not found' });
          await store.update('invites', invite.id, { status: 'revoked' });
          return send(204);
        }
      }
      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
