'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
//
// Greenhouses: { id, name, growers: [userId] }   (written by the site setup with putGreenhouse)
// Rules:       { id, greenhouse, name, ...condition fields, createdBy, createdAt, updatedAt }
// Readings:    { greenhouse, sensor, at, values }
function createStore() {
  const greenhouses = new Map();
  const rules = new Map();
  const readings = [];
  const lastAlert = new Map(); // rule id -> time of its last alert
  const copy = (value) => (value == null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async putGreenhouse(greenhouse) {
      await roundTrip();
      greenhouses.set(greenhouse.id, copy({ growers: [], ...greenhouse }));
    },

    async getGreenhouse(id) {
      await roundTrip();
      return copy(greenhouses.get(id));
    },

    // Adds a rule unless its greenhouse already has `max` rules. Resolves to true, or false at the limit.
    async insertRule(rule, max) {
      await roundTrip();
      const count = [...rules.values()].filter((r) => r.greenhouse === rule.greenhouse).length;
      if (count >= max) return false;
      rules.set(rule.id, copy(rule));
      return true;
    },

    async getRule(id) {
      await roundTrip();
      return copy(rules.get(id));
    },

    // The rules of a greenhouse, oldest first.
    async listRules(greenhouseId) {
      await roundTrip();
      return [...rules.values()].filter((r) => r.greenhouse === greenhouseId).map(copy);
    },

    // Sets the given fields. Resolves to the updated rule, or null when there is none.
    async updateRule(id, changes) {
      await roundTrip();
      const rule = rules.get(id);
      if (!rule) return null;
      Object.assign(rule, copy(changes), { id, greenhouse: rule.greenhouse });
      return copy(rule);
    },

    async deleteRule(id) {
      await roundTrip();
      lastAlert.delete(id);
      return rules.delete(id);
    },

    async addReading(reading) {
      await roundTrip();
      readings.push(copy(reading));
    },

    async listReadings(greenhouseId) {
      await roundTrip();
      return readings.filter((r) => r.greenhouse === greenhouseId).map(copy);
    },

    // In one step: when the rule has not alerted in (at - windowMs, at], records `at` as its last alert and
    // resolves to true; otherwise resolves to false.
    async claimAlert(ruleId, at, windowMs) {
      await roundTrip();
      const last = lastAlert.get(ruleId);
      if (last !== undefined && last > at - windowMs) return false;
      lastAlert.set(ruleId, at);
      return true;
    },
  };
}

module.exports = { createStore };
