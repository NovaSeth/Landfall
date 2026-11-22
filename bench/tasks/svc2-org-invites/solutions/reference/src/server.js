'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { isEmail } = require('./email.js');

const MAX_BODY_BYTES = 16 * 1024;
const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
const silentLogger = { info() {}, warn() {}, error() {} };
const RANK = { member: 1, admin: 2, owner: 3 };
const INVITE_ROLES = new Set(['admin', 'member']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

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

async function readObject(req) {
  const body = await readJson(req);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) fail(400, 'the body must be a JSON object');
  return body;
}

const newId = (prefix) => `${prefix}_${crypto.randomBytes(12).toString('base64url')}`;
const newToken = () => crypto.randomBytes(32).toString('base64url'); // 256 bits from the CSPRNG
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex'); // only the digest is stored
const memberKey = (orgId, userId) => `${orgId}/${userId}`;
const isName = (name) => typeof name === 'string' && name.length >= 1 && name.length <= 100 && name.trim().length > 0;

// Only these fields ever leave the service.
const orgView = (org) => ({ id: org.id, name: org.name, plan: org.plan, seatLimit: org.seatLimit, createdAt: org.createdAt });
const memberView = (m) => ({ userId: m.userId, email: m.email, role: m.role, joinedAt: m.joinedAt });
const inviteView = (i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt });

// [method, pattern, handler name]. Path parameters are decoded segments.
const ROUTES = [
  ['POST', ['orgs'], 'createOrg'],
  ['GET', ['orgs'], 'listOrgs'],
  ['GET', ['orgs', ':org'], 'getOrg'],
  ['PATCH', ['orgs', ':org'], 'renameOrg'],
  ['DELETE', ['orgs', ':org'], 'deleteOrg'],
  ['GET', ['orgs', ':org', 'members'], 'listMembers'],
  ['PATCH', ['orgs', ':org', 'members', ':userId'], 'changeRole'],
  ['DELETE', ['orgs', ':org', 'members', ':userId'], 'removeMember'],
  ['POST', ['orgs', ':org', 'invites'], 'invite'],
  ['GET', ['orgs', ':org', 'invites'], 'listInvites'],
  ['DELETE', ['orgs', ':org', 'invites', ':id'], 'revokeInvite'],
  ['POST', ['invites', 'accept'], 'accept'],
];

function match(method, path) {
  let segments;
  try {
    segments = path.split('/').slice(1).map(decodeURIComponent);
  } catch {
    return null;
  }
  for (const [verb, pattern, name] of ROUTES) {
    if (verb !== method || pattern.length !== segments.length) continue;
    const params = {};
    if (pattern.every((part, i) => (part.startsWith(':') ? (params[part.slice(1)] = segments[i]) !== '' : part === segments[i]))) {
      return { name, params };
    }
  }
  return null;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, accounts, mailer, clock, logger.
function createServer({ store, accounts, mailer, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const now = () => clock.now();
  const iso = (ms) => new Date(ms).toISOString();

  // The organization and the caller's membership, or 404 when either is missing; 403 when the role is too low.
  async function access(orgId, user, needed) {
    const [org, membership] = await Promise.all([store.get('orgs', orgId), store.get('members', memberKey(orgId, user.id))]);
    if (!org || !membership) fail(404, 'organization not found');
    if (RANK[membership.role] < RANK[needed]) fail(403, `this needs the ${needed} role`);
    return { org, membership };
  }

  const ownerCount = async (tx, orgId) => (await tx.find('members', { orgId, role: 'owner' })).length;

  const handlers = {
    async createOrg({ user, req }) {
      const { name } = await readObject(req);
      if (!isName(name)) fail(400, 'name must be 1 to 100 characters');
      const createdAt = iso(now());
      const org = { id: newId('org'), name, plan: 'free', seatLimit: 5, createdAt };
      await store.insert('orgs', org);
      await store.insert('members', { id: memberKey(org.id, user.id), orgId: org.id, userId: user.id, email: user.email, role: 'owner', joinedAt: createdAt });
      logger.info('organization created', { orgId: org.id, userId: user.id });
      return [201, orgView(org)];
    },

    async listOrgs({ user }) {
      const memberships = await store.find('members', { userId: user.id });
      const orgs = await Promise.all(memberships.map((m) => store.get('orgs', m.orgId)));
      return [200, memberships.flatMap((m, i) => (orgs[i] ? [{ id: orgs[i].id, name: orgs[i].name, role: m.role }] : []))];
    },

    async getOrg({ user, params }) {
      const { org } = await access(params.org, user, 'member');
      return [200, orgView(org)];
    },

    async renameOrg({ user, params, req }) {
      await access(params.org, user, 'owner');
      const { name } = await readObject(req);
      if (!isName(name)) fail(400, 'name must be 1 to 100 characters');
      const org = await store.update('orgs', params.org, { name });
      if (!org) fail(404, 'organization not found');
      return [200, orgView(org)];
    },

    async deleteOrg({ user, params }) {
      await access(params.org, user, 'owner');
      await store.transaction(async (tx) => {
        for (const m of await tx.find('members', { orgId: params.org })) await tx.remove('members', m.id);
        for (const i of await tx.find('invites', { orgId: params.org })) await tx.remove('invites', i.id);
        await tx.remove('orgs', params.org);
      });
      logger.info('organization deleted', { orgId: params.org, userId: user.id });
      return [204];
    },

    async listMembers({ user, params }) {
      await access(params.org, user, 'member');
      const members = await store.find('members', { orgId: params.org });
      members.sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt));
      return [200, members.map(memberView)];
    },

    async changeRole({ user, params, req }) {
      const { membership: actor } = await access(params.org, user, 'admin');
      const { role } = await readObject(req);
      if (!Object.hasOwn(RANK, role)) fail(400, 'role must be owner, admin or member');
      const updated = await store.transaction(async (tx) => {
        const target = await tx.get('members', memberKey(params.org, params.userId));
        if (!target) fail(404, 'member not found');
        // Nobody hands out or takes away a role above their own: only owners make or unmake owners.
        if (actor.role !== 'owner' && (role === 'owner' || target.role === 'owner')) fail(403, 'only an owner can change an owner');
        if (target.role === 'owner' && role !== 'owner' && (await ownerCount(tx, params.org)) <= 1) fail(409, 'the organization needs an owner');
        return tx.update('members', target.id, { role });
      });
      logger.info('member role changed', { orgId: params.org, userId: params.userId, role, by: user.id });
      return [200, memberView(updated)];
    },

    async removeMember({ user, params }) {
      const { membership: actor } = await access(params.org, user, 'admin');
      await store.transaction(async (tx) => {
        const target = await tx.get('members', memberKey(params.org, params.userId));
        if (!target) fail(404, 'member not found');
        if (actor.role !== 'owner' && target.role === 'owner') fail(403, 'only an owner can remove an owner');
        if (target.role === 'owner' && (await ownerCount(tx, params.org)) <= 1) fail(409, 'the organization needs an owner');
        await tx.remove('members', target.id);
      });
      logger.info('member removed', { orgId: params.org, userId: params.userId, by: user.id });
      return [204];
    },

    async invite({ user, params, req }) {
      const { org } = await access(params.org, user, 'admin');
      const { email, role } = await readObject(req);
      if (!isEmail(email)) fail(400, 'email must be a valid e-mail address');
      if (!INVITE_ROLES.has(role)) fail(400, 'role must be admin or member');
      const token = newToken();
      const createdAt = now();
      const invite = {
        id: newId('inv'), orgId: org.id, email, role, tokenHash: digest(token), invitedBy: user.id,
        createdAt: iso(createdAt), expiresAt: iso(createdAt + INVITE_TTL_MS), status: 'pending',
      };
      await store.insert('invites', invite);
      try {
        await mailer.send({ to: email, orgName: org.name, role, token, expiresAt: invite.expiresAt });
      } catch (error) {
        await store.remove('invites', invite.id);
        logger.error('invitation mail failed', { orgId: org.id, inviteId: invite.id, error: error?.message });
        fail(502, 'the invitation mail could not be sent');
      }
      logger.info('invitation sent', { orgId: org.id, inviteId: invite.id, role, by: user.id });
      return [201, inviteView(invite)];
    },

    async listInvites({ user, params }) {
      await access(params.org, user, 'admin');
      const at = now();
      const pending = (await store.find('invites', { orgId: params.org, status: 'pending' })).filter((i) => Date.parse(i.expiresAt) > at);
      pending.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      return [200, pending.map(inviteView)];
    },

    async revokeInvite({ user, params }) {
      await access(params.org, user, 'admin');
      const revoked = await store.transaction(async (tx) => {
        const invite = await tx.get('invites', params.id);
        // An id from another organization is treated like an unknown one.
        if (!invite || invite.orgId !== params.org || invite.status !== 'pending' || Date.parse(invite.expiresAt) <= now()) return false;
        await tx.update('invites', invite.id, { status: 'revoked' });
        return true;
      });
      if (!revoked) fail(404, 'invitation not found');
      logger.info('invitation revoked', { orgId: params.org, inviteId: params.id, by: user.id });
      return [204];
    },

    async accept({ user, req }) {
      const { token } = await readObject(req);
      if (typeof token !== 'string' || token.length === 0) fail(400, 'token must be a string');
      // One transaction: the seat count, the membership and the used-up invitation change together.
      const joined = await store.transaction(async (tx) => {
        const [invite] = await tx.find('invites', { tokenHash: digest(token), status: 'pending' });
        const org = invite && (await tx.get('orgs', invite.orgId));
        if (!invite || !org) fail(404, 'invitation not found');
        if (now() >= Date.parse(invite.expiresAt)) fail(410, 'the invitation has expired');
        if (await tx.get('members', memberKey(org.id, user.id))) fail(409, 'already a member');
        const members = await tx.find('members', { orgId: org.id });
        if (members.length >= org.seatLimit) fail(409, 'the organization has no free seat');
        await tx.insert('members', { id: memberKey(org.id, user.id), orgId: org.id, userId: user.id, email: user.email, role: invite.role, joinedAt: iso(now()) });
        await tx.update('invites', invite.id, { status: 'accepted', acceptedBy: user.id });
        return { orgId: org.id, role: invite.role, inviteId: invite.id };
      });
      logger.info('invitation accepted', { orgId: joined.orgId, inviteId: joined.inviteId, userId: user.id });
      return [200, { orgId: joined.orgId, role: joined.role }];
    },
  };

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });
      const route = match(req.method, path);
      if (!route) return send(404, { error: 'not found' });
      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? accounts.userFor(header.slice(7)) : null;
      if (!user) return send(401, { error: 'sign in with an API key' });
      const [status, body] = await handlers[route.name]({ user, params: route.params, req });
      return send(status, body);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url.split('?', 1)[0], error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
