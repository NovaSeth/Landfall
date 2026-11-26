'use strict';
const { unauthenticated, forbidden } = require('./http.js');

// Roles, lowest first; a role may do everything the roles below it may do.
const RANK = { packer: 1, support: 2, manager: 3, owner: 4 };

// The signed-in staff member { userId, shopId, role }; 401 without a valid session.
function staffMember(req, staff) {
  const header = req.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer (\S{1,200})$/.exec(header) : null;
  const member = match ? staff.lookup(match[1]) : null;
  if (!member) throw unauthenticated();
  return member;
}

// 403 unless the member has at least this role.
function requireRole(member, role) {
  if ((RANK[member.role] ?? 0) < RANK[role]) throw forbidden();
}

const atLeast = (member, role) => (RANK[member.role] ?? 0) >= RANK[role];

module.exports = { staffMember, requireRole, atLeast, RANK };
