'use strict';

// The employee directory, synchronised from the company's HR system (this service only reads it).
// An employee is { id, name, email, managerId, roles }: managerId is the id of their manager or null; roles is a
// list from 'employee', 'hr', 'finance' (everyone has 'employee').
function createDirectory(employees = []) {
  const byId = new Map();
  const directory = {
    add(employee) {
      const roles = [...new Set(['employee', ...(employee.roles ?? [])])];
      byId.set(employee.id, { id: employee.id, name: employee.name, email: employee.email ?? null, managerId: employee.managerId ?? null, roles });
      return directory;
    },
    // The employee with this id, or null.
    get(id) {
      const e = byId.get(id);
      return e ? structuredClone(e) : null;
    },
    // The employees whose manager is this id.
    reportsOf(id) {
      return [...byId.values()].filter((e) => e.managerId === id).map((e) => structuredClone(e));
    },
  };
  employees.forEach((e) => directory.add(e));
  return directory;
}

module.exports = { createDirectory };
