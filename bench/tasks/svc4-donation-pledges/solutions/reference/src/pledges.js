'use strict';
// Monthly pledges by SEPA direct debit, built like donations. The payment provider holds the mandate and the account
// details; we keep only the mandate id and the last four characters of the IBAN, and never log account data.
const { problems, paginate, newestFirst } = require('./http.js');
const { formatAmount } = require('./money.js');
const { giftAmount, openCampaign, optionalText, optionalBoolean, newId, MESSAGE_MAX } = require('./donations.js');

const HOLDER_MAX = 70; // SEPA allows 70 characters for the account holder

// ISO 13616 IBAN in electronic format, or null. Accepts spaces and lower case as people type them.
function normaliseIban(value) {
  if (typeof value !== 'string' || value.length > 50) return null;
  const iban = value.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const digits = char >= 'A' ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1 ? iban : null;
}

const maskIban = (last4) => `•••• ${last4}`;

function present(p) {
  return {
    id: p.id,
    campaign_id: p.campaign_id,
    amount: formatAmount(p.amount_minor, p.currency),
    day_of_month: p.day_of_month,
    account_holder: p.account_holder,
    iban: maskIban(p.iban_last4),
    anonymous: p.anonymous,
    message: p.message,
    status: p.status,
    created_at: p.created_at,
    cancelled_at: p.cancelled_at,
  };
}

function pledgeRoutes(router) {
  router.on('POST', '/campaigns/:id/pledges', async (ctx) => {
    const { store, payments, logger, clock, user } = ctx;
    const campaign = openCampaign(ctx);
    const body = await ctx.body();
    const errors = [];
    const amountMinor = giftAmount(body, campaign, errors);
    const day = body.day_of_month;
    if (!Number.isInteger(day) || day < 1 || day > 28) errors.push({ pointer: '/day_of_month', detail: 'must be a whole number from 1 to 28' });
    const iban = normaliseIban(body.iban);
    if (!iban) errors.push({ pointer: '/iban', detail: 'must be a valid IBAN' });
    const holder = optionalText(body, 'account_holder', HOLDER_MAX, errors);
    if (holder === null) errors.push({ pointer: '/account_holder', detail: 'is required' });
    const anonymous = optionalBoolean(body, 'anonymous', errors);
    const message = optionalText(body, 'message', MESSAGE_MAX, errors);
    if (errors.length) throw problems.validation(errors);

    const id = newId('plg');
    let mandate;
    try {
      mandate = await payments.createMandate({ iban, account_holder: holder, reference: id });
    } catch (error) {
      logger.error('payment provider failed', { pledge_id: id, campaign_id: campaign.id, error: String(error?.message ?? error).replaceAll(iban, '[iban]') });
      throw problems.paymentUnavailable();
    }
    if (mandate.status !== 'active') {
      logger.warn('mandate rejected', { pledge_id: id, campaign_id: campaign.id, donor_id: user.id });
      throw problems.paymentDeclined('the bank account was not accepted for direct debit');
    }

    const pledge = {
      id,
      campaign_id: campaign.id,
      donor_id: user.id,
      amount_minor: amountMinor,
      currency: campaign.currency,
      day_of_month: day,
      account_holder: holder,
      iban_last4: iban.slice(-4),
      mandate_id: mandate.id,
      anonymous,
      message,
      status: 'active',
      created_at: new Date(clock.now()).toISOString(),
      cancelled_at: null,
      cancelled_by: null,
    };
    try {
      await store.insert('pledges', pledge);
    } catch (error) {
      // A mandate without a pledge would be debited by nobody we know of: end it before failing.
      await payments.cancelMandate(mandate.id).catch((cancelError) => logger.error('mandate cancel failed', { pledge_id: id, mandate_id: mandate.id, error: String(cancelError) }));
      throw error;
    }
    logger.info('pledge created', { pledge_id: id, campaign_id: campaign.id, donor_id: user.id, amount_minor: amountMinor, currency: campaign.currency, day_of_month: day });
    return [201, present(pledge)];
  });

  // A pledge the caller may see: their own, or any for fundraisers. 404 otherwise.
  async function load(ctx) {
    const pledge = await ctx.store.get('pledges', ctx.params.id);
    if (!pledge || (pledge.donor_id !== ctx.user.id && ctx.user.role !== 'fundraiser')) throw problems.notFound('no such pledge');
    return pledge;
  }

  router.on('GET', '/me/pledges', async (ctx) => {
    const mine = (await ctx.store.find('pledges', { donor_id: ctx.user.id })).sort(newestFirst);
    const page = paginate(mine, ctx.query);
    return [200, { ...page, items: page.items.map(present) }];
  });

  router.on('GET', '/pledges/:id', async (ctx) => [200, present(await load(ctx))]);

  router.on('POST', '/pledges/:id/cancel', async (ctx) => {
    const pledge = await load(ctx);
    if (pledge.status !== 'active') throw problems.conflict(`the pledge is ${pledge.status}`);
    try {
      await ctx.payments.cancelMandate(pledge.mandate_id);
    } catch (error) {
      ctx.logger.error('payment provider failed', { pledge_id: pledge.id, error: String(error) });
      throw problems.paymentUnavailable();
    }
    const updated = await ctx.store.update('pledges', pledge.id, { status: 'cancelled', cancelled_at: new Date(ctx.clock.now()).toISOString(), cancelled_by: ctx.user.id }, { expect: { status: 'active' } });
    if (!updated) throw problems.conflict('the pledge was cancelled in the meantime');
    ctx.logger.info('pledge cancelled', { pledge_id: pledge.id, campaign_id: pledge.campaign_id, user_id: ctx.user.id });
    return [200, present(updated)];
  });

  router.on('GET', '/campaigns/:id/pledges', async (ctx) => {
    if (ctx.user.role !== 'fundraiser') throw problems.forbidden('only fundraisers see all pledges');
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const all = (await ctx.store.find('pledges', { campaign_id: campaign.id })).sort(newestFirst);
    const page = paginate(all, ctx.query);
    return [200, {
      ...page,
      items: page.items.map((p) => {
        const donor = ctx.people.get(p.donor_id);
        return { ...present(p), donor: donor && { id: donor.id, name: donor.name, email: donor.email }, mandate_id: p.mandate_id };
      }),
    }];
  });
}

module.exports = { pledgeRoutes, normaliseIban };
