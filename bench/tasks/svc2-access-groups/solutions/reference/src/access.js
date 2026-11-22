'use strict';
// Who a user is for permission purposes (their user id, their IdP groups and every group they belong to), and the
// effective permission that follows from a document's grants.

const RANK = { none: 0, view: 1, edit: 2, manage: 3 };
const PERMISSIONS = new Set(['view', 'edit', 'manage', 'deny']);
const KINDS = new Set(['user', 'group', 'idp']);

class Unavailable extends Error {}

const edgeKey = (kind, id) => `${kind}\u0000${id}`;

// Resolves to { userId, idp: Set, groups: Set } for a user. The groups are found by one breadth-first walk up the
// membership edges of the user's tenant, visiting each group once, so the cost grows with the number of groups and
// edges (never with the number of paths) and cycles end the walk instead of repeating it. When the identity provider
// cannot be read the answer is not guessed: the caller gets Unavailable, and no decision is made without the user's
// IdP groups (a deny on one of them must not disappear).
async function principalsOf({ store, directory }, user) {
  let idp;
  try {
    idp = await directory.groupsOf(user.id);
  } catch (error) {
    throw new Unavailable(`identity provider: ${error && error.message}`);
  }
  if (!Array.isArray(idp)) throw new Unavailable('identity provider: unexpected answer');
  const edges = await store.list('members', { tenant: user.tenant });
  const parents = new Map();
  for (const edge of edges) {
    const key = edgeKey(edge.kind, edge.member);
    if (!parents.has(key)) parents.set(key, []);
    parents.get(key).push(edge.group);
  }
  const groups = new Set();
  const queue = [edgeKey('user', user.id), ...idp.map((g) => edgeKey('idp', String(g)))];
  while (queue.length > 0) {
    for (const group of parents.get(queue.pop()) ?? []) {
      if (groups.has(group)) continue;
      groups.add(group);
      queue.push(edgeKey('group', group));
    }
  }
  return { userId: user.id, idp: new Set(idp.map(String)), groups };
}

function applies(grant, who) {
  if (grant.kind === 'user') return grant.subject === who.userId;
  if (grant.kind === 'group') return who.groups.has(grant.subject);
  return grant.kind === 'idp' && who.idp.has(grant.subject);
}

// The effective permission from the grants of one document: 'none' when an applicable grant is a deny, otherwise
// the highest applicable permission.
function effective(grants, who) {
  let best = 'none';
  for (const grant of grants) {
    if (!applies(grant, who)) continue;
    if (grant.permission === 'deny') return 'none';
    if (RANK[grant.permission] > RANK[best]) best = grant.permission;
  }
  return best;
}

const atLeast = (permission, needed) => RANK[permission] >= RANK[needed];

module.exports = { principalsOf, effective, atLeast, Unavailable, RANK, PERMISSIONS, KINDS };
