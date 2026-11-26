'use strict';
const { unauthenticated } = require('./problems.js');

// The signed-in employee: { id, name, managerId, roles }. Throws 401 without a valid token.
function signedIn(req, { tokens, directory }) {
  const header = req.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer ([\x21-\x7e]{1,200})$/.exec(header) : null;
  const employeeId = match ? tokens.verify(match[1]) : null;
  const employee = employeeId ? directory.get(employeeId) : null;
  if (!employee) throw unauthenticated();
  return employee;
}

const hasRole = (actor, role) => Array.isArray(actor.roles) && actor.roles.includes(role);

// Whether the actor may see records that belong to ownerId: their own, their direct reports', or anyone's for hr.
function canSee(directory, actor, ownerId) {
  if (actor.id === ownerId) return true;
  if (hasRole(actor, 'hr')) return true;
  const owner = directory.get(ownerId);
  return Boolean(owner) && owner.managerId === actor.id;
}

// Whether the actor may decide (approve or reject) a request of ownerId: the owner's manager, or hr standing in for an
// absent manager. Nobody decides their own request, whatever their roles.
function canDecide(directory, actor, ownerId) {
  if (actor.id === ownerId) return false;
  if (hasRole(actor, 'hr')) return true;
  const owner = directory.get(ownerId);
  return Boolean(owner) && owner.managerId === actor.id;
}

module.exports = { signedIn, hasRole, canSee, canDecide };
