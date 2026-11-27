'use strict';
const crypto = require('node:crypto');
const { fail } = require('../errors.js');
const { parseExpression } = require('./conditions.js');

const MAX_RULES_PER_GREENHOUSE = 50;
const THRESHOLD_FIELDS = ['metric', 'op', 'value'];

// What callers see of a rule (docs/conventions.md, "Responses"). A rule has either metric, op and value or an
// expression; the fields it does not use are null.
function ruleView(rule) {
  const expression = typeof rule.expression === 'string' ? rule.expression : null;
  return {
    id: rule.id,
    greenhouse: rule.greenhouse,
    name: rule.name,
    metric: expression === null ? rule.metric : null,
    op: expression === null ? rule.op : null,
    value: expression === null ? rule.value : null,
    expression,
    createdBy: rule.createdBy,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

const given = (input) => THRESHOLD_FIELDS.filter((field) => input[field] !== undefined);

// The condition fields of a new rule, checked: { metric, op, value, expression } with the unused ones null.
function conditionOf(input) {
  const threshold = given(input);
  if (input.expression !== undefined) {
    if (threshold.length > 0) throw fail('invalid_input', 'a rule has either an expression or metric, op and value', { field: 'body.expression' });
    parseExpression(input.expression);
    return { metric: null, op: null, value: null, expression: input.expression };
  }
  const missing = THRESHOLD_FIELDS.find((field) => input[field] === undefined);
  if (missing) throw fail('invalid_input', `body.${missing} is required (or give an expression)`, { field: `body.${missing}` });
  return { metric: input.metric, op: input.op, value: input.value, expression: null };
}

// The condition changes a PATCH makes to an existing rule (docs/rules.md, "Changing a rule").
function conditionChanges(rule, changes) {
  const threshold = given(changes);
  if (changes.expression !== undefined) {
    if (threshold.length > 0) throw fail('invalid_input', 'a rule has either an expression or metric, op and value', { field: 'body.expression' });
    parseExpression(changes.expression);
    return { metric: null, op: null, value: null, expression: changes.expression };
  }
  if (threshold.length === 0) return {};
  if (typeof rule.expression === 'string') {
    const missing = THRESHOLD_FIELDS.find((field) => changes[field] === undefined);
    if (missing) throw fail('invalid_input', `body.${missing} is required to turn an expression rule into a threshold rule`, { field: `body.${missing}` });
    return { metric: changes.metric, op: changes.op, value: changes.value, expression: null };
  }
  return Object.fromEntries(threshold.map((field) => [field, changes[field]]));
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
    async create(actor, greenhouseId, input) {
      await access.growerOf(actor, greenhouseId);
      const condition = conditionOf(input);
      const at = nowIso();
      const rule = { id: `rule_${crypto.randomBytes(8).toString('hex')}`, greenhouse: greenhouseId, name: input.name, ...condition, createdBy: actor.id, createdAt: at, updatedAt: at };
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
      const rule = await ownRule(actor, greenhouseId, id);
      const fields = { ...conditionChanges(rule, changes) };
      if (changes.name !== undefined) fields.name = changes.name;
      const updated = await store.updateRule(id, { ...fields, updatedAt: nowIso() });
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
