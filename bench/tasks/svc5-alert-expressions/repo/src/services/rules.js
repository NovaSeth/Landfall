'use strict';
const crypto = require('node:crypto');
const { fail } = require('../errors.js');

const MAX_RULES_PER_GREENHOUSE = 50;

// What callers see of a rule (docs/conventions.md, "Responses").
function ruleView(rule) {
  return {
    id: rule.id,
    greenhouse: rule.greenhouse,
    name: rule.name,
    metric: rule.metric,
    op: rule.op,
    value: rule.value,
    createdBy: rule.createdBy,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

function createRuleService({ store, clock, logger, access }) {
  const nowIso = () => new Date(clock.now()).toISOString();

  async function ownRule(actor, greenhouseId, id) {
    await access.growerOf(actor, greenhouseId);
    const rule = await store.getRule(id);
    if (!rule || rule.greenhouse !== greenhouseId) throw fail('not_found', 'no such rule');
    return rule;
  }

  return {
    async create(actor, greenhouseId, { name, metric, op, value }) {
      await access.growerOf(actor, greenhouseId);
      const at = nowIso();
      const rule = { id: `rule_${crypto.randomBytes(8).toString('hex')}`, greenhouse: greenhouseId, name, metric, op, value, createdBy: actor.id, createdAt: at, updatedAt: at };
      if (!(await store.insertRule(rule, MAX_RULES_PER_GREENHOUSE))) throw fail('conflict', `a greenhouse has at most ${MAX_RULES_PER_GREENHOUSE} rules`);
      logger.info('rule.created', { actor: actor.id, greenhouse: greenhouseId, rule: rule.id });
      return ruleView(rule);
    },

    async list(actor, greenhouseId) {
      await access.growerOf(actor, greenhouseId);
      return (await store.listRules(greenhouseId)).map(ruleView);
    },

    async get(actor, greenhouseId, id) {
      return ruleView(await ownRule(actor, greenhouseId, id));
    },

    // Changes the fields given (docs/rules.md, "Changing a rule").
    async update(actor, greenhouseId, id, changes) {
      await ownRule(actor, greenhouseId, id);
      const updated = await store.updateRule(id, { ...changes, updatedAt: nowIso() });
      if (!updated) throw fail('not_found', 'no such rule');
      logger.info('rule.updated', { actor: actor.id, greenhouse: greenhouseId, rule: id, fields: Object.keys(changes) });
      return ruleView(updated);
    },

    async remove(actor, greenhouseId, id) {
      await ownRule(actor, greenhouseId, id);
      await store.deleteRule(id);
      logger.info('rule.deleted', { actor: actor.id, greenhouse: greenhouseId, rule: id });
    },
  };
}

module.exports = { createRuleService, ruleView, MAX_RULES_PER_GREENHOUSE };
