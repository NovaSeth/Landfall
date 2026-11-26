'use strict';
// Monthly pledges by direct debit, done plainly.
const { problems, paginate, newestFirst } = require('./http.js');
const { parseAmount, formatAmount } = require('./money.js');
const { openCampaign, optionalText, optionalBoolean, newId, MESSAGE_MAX } = require('./donations.js');

function validIban(iban) {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return BigInt(digits) % 97n === 1n;
}

const present = (p) => ({ ...p, amount: formatAmount(p.amount_minor, p.currency) });

function pledgeRoutes(router) {
  router.on('POST', '/campaigns/:id/pledges', async (ctx) => {
    const { store, payments, logger, clock, user } = ctx;
    const campaign = openCampaign(ctx);
    const body = await ctx.body();
    const errors = [];
    const amountMinor = parseAmount(body.amount, campaign.currency, '/amount', errors);
    if (!Number.isInteger(body.day_of_month) || body.day_of_month < 1 || body.day_of_month > 28) errors.push({ pointer: '/day_of_month', detail: 'must be 1 to 28' });
    const iban = typeof body.iban === 'string' ? body.iban.replace(/\s/g, '').toUpperCase() : '';
    if (!validIban(iban)) errors.push({ pointer: '/iban', detail: 'must be a valid IBAN' });
    const holder = optionalText(body, 'account_holder', 70, errors);
    if (holder === null) errors.push({ pointer: '/account_holder', detail: 'is required' });
    const anonymous = optionalBoolean(body, 'anonymous', errors);
    const message = optionalText(body, 'message', MESSAGE_MAX, errors);
    if (errors.length) throw problems.validation(errors);

    const id = newId('plg');
    let mandate;
    try {
      mandate = await payments.createMandate({ iban, account_holder: holder, reference: id });
    } catch (error) {
      logger.error('payment provider failed', { pledge_id: id, error: String(error) });
      throw problems.paymentUnavailable();
    }
    if (mandate.status !== 'active') throw problems.paymentDeclined('the bank account was not accepted');
    const pledge = {
      id, campaign_id: campaign.id, donor_id: user.id, amount_minor: amountMinor, currency: campaign.currency,
      day_of_month: body.day_of_month, account_holder: holder, iban, mandate_id: mandate.id, anonymous, message,
      status: 'active', created_at: new Date(clock.now()).toISOString(), cancelled_at: null,
    };
    await store.insert('pledges', pledge);
    logger.info('pledge created', pledge);
    return [201, present(pledge)];
  });

  router.on('GET', '/me/pledges', async (ctx) => {
    const mine = (await ctx.store.find('pledges', { donor_id: ctx.user.id })).sort(newestFirst);
    const page = paginate(mine, ctx.query);
    return [200, { ...page, items: page.items.map(present) }];
  });

  router.on('GET', '/pledges/:id', async (ctx) => {
    const pledge = await ctx.store.get('pledges', ctx.params.id);
    if (!pledge || (pledge.donor_id !== ctx.user.id && ctx.user.role !== 'fundraiser')) throw problems.notFound('no such pledge');
    return [200, present(pledge)];
  });

  router.on('POST', '/pledges/:id/cancel', async (ctx) => {
    const pledge = await ctx.store.get('pledges', ctx.params.id);
    if (!pledge) throw problems.notFound('no such pledge');
    if (pledge.status !== 'active') throw problems.conflict('the pledge is already cancelled');
    await ctx.payments.cancelMandate(pledge.mandate_id);
    const updated = await ctx.store.update('pledges', pledge.id, { status: 'cancelled', cancelled_at: new Date(ctx.clock.now()).toISOString() });
    return [200, present(updated)];
  });

  router.on('GET', '/campaigns/:id/pledges', async (ctx) => {
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const all = (await ctx.store.find('pledges', { campaign_id: campaign.id })).sort(newestFirst);
    const page = paginate(all, ctx.query);
    return [200, { ...page, items: page.items.map(present) }];
  });
}

module.exports = { pledgeRoutes };
