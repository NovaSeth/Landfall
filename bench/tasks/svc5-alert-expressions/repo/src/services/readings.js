'use strict';
const { fail } = require('../errors.js');
const { matches, describe } = require('./conditions.js');

const ALERT_WINDOW_MS = 60 * 60 * 1000;

function createReadingService({ store, clock, notifier, logger, access }) {
  async function alert(greenhouse, rule, at) {
    const text = `Greenhouse ${greenhouse.name}: rule "${rule.name}" matched (${describe(rule)}) at ${at}`;
    for (const grower of greenhouse.growers) {
      try {
        await notifier.send(grower, text);
      } catch (error) {
        logger.warn('alert.failed', { greenhouse: greenhouse.id, rule: rule.id, grower, error: String(error && error.message) });
      }
    }
  }

  return {
    // Stores a sensor reading and checks every rule of the greenhouse against it. A rule that matches alerts the
    // growers at most once per hour (docs/conventions.md, "Alerts").
    async record(actor, greenhouseId, values) {
      const greenhouse = await access.sensorOf(actor, greenhouseId);
      if (Object.keys(values).length === 0) throw fail('invalid_input', 'a reading has at least one value', { field: 'body' });
      const now = clock.now();
      const at = new Date(now).toISOString();
      await store.addReading({ greenhouse: greenhouseId, sensor: actor.id, at, values });
      const matched = [];
      const notified = [];
      for (const rule of await store.listRules(greenhouseId)) {
        if (!matches(rule, values)) continue;
        matched.push(rule.id);
        if (await store.claimAlert(rule.id, now, ALERT_WINDOW_MS)) {
          notified.push(rule.id);
          await alert(greenhouse, rule, at);
        }
      }
      logger.info('reading.recorded', { actor: actor.id, greenhouse: greenhouseId, matched: matched.length, notified: notified.length });
      return { reading: { greenhouse: greenhouseId, at, values }, matched, notified };
    },
  };
}

module.exports = { createReadingService, ALERT_WINDOW_MS };
