'use strict';
// One-off donations by card. See docs/donations.md.
const crypto = require('node:crypto');
const { problems, paginate, newestFirst } = require('./http.js');
const { parseAmount, formatAmount, major } = require('./money.js');

const LIMITS = { min: 1, max: 10000 }; // per gift, in whole units of the campaign's currency
const MESSAGE_MAX = 280;
const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;

// Optional text field: null when absent; otherwise a string of at most `max` characters, trimmed.
function optionalText(body, name, max, errors) {
  const value = body[name];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max) { errors.push({ pointer: `/${name}`, detail: `must be text of at most ${max} characters` }); return undefined; }
  return value.trim() || null;
}

// Optional boolean field, false when absent. Only true and false are booleans.
function optionalBoolean(body, name, errors) {
  const value = body[name];
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') { errors.push({ pointer: `/${name}`, detail: 'must be true or false' }); return undefined; }
  return value;
}

// Amount of one gift: valid money in the campaign's currency, within the limits.
function giftAmount(body, campaign, errors) {
  const minor = parseAmount(body.amount, campaign.currency, '/amount', errors);
  if (minor === undefined) return undefined;
  if (minor < major(LIMITS.min, campaign.currency) || minor > major(LIMITS.max, campaign.currency)) {
    errors.push({ pointer: '/amount/value', detail: `must be from ${formatAmount(major(LIMITS.min, campaign.currency), campaign.currency).value} to ${formatAmount(major(LIMITS.max, campaign.currency), campaign.currency).value}` });
    return undefined;
  }
  return minor;
}

// The campaign of the path, open for gifts.
function openCampaign(ctx) {
  const campaign = ctx.campaigns.get(ctx.params.id);
  if (!campaign) throw problems.notFound('no such campaign');
  if (campaign.status !== 'open') throw problems.campaignClosed();
  return campaign;
}

const present = (d) => ({ id: d.id, campaign_id: d.campaign_id, amount: formatAmount(d.amount_minor, d.currency), anonymous: d.anonymous, message: d.message, created_at: d.created_at });

function donationRoutes(router) {
  router.on('POST', '/campaigns/:id/donations', async (ctx) => {
    const { store, payments, logger, clock, user } = ctx;
    const campaign = openCampaign(ctx);
    const body = await ctx.body();
    const errors = [];
    const amountMinor = giftAmount(body, campaign, errors);
    const token = body.payment_token;
    if (typeof token !== 'string' || !/^tok_[A-Za-z0-9]{8,64}$/.test(token)) errors.push({ pointer: '/payment_token', detail: 'must be a payment token from the card form' });
    const anonymous = optionalBoolean(body, 'anonymous', errors);
    const message = optionalText(body, 'message', MESSAGE_MAX, errors);
    if (errors.length) throw problems.validation(errors);

    const id = newId('don');
    let charge;
    try {
      charge = await payments.charge({ amount_minor: amountMinor, currency: campaign.currency, token, reference: id });
    } catch (error) {
      logger.error('payment provider failed', { donation_id: id, campaign_id: campaign.id, error: String(error) });
      throw problems.paymentUnavailable();
    }
    if (charge.status !== 'succeeded') {
      logger.warn('payment declined', { donation_id: id, campaign_id: campaign.id, donor_id: user.id, decline_code: charge.decline_code ?? null });
      throw problems.paymentDeclined();
    }

    const donation = { id, campaign_id: campaign.id, donor_id: user.id, amount_minor: amountMinor, currency: campaign.currency, anonymous, message, charge_id: charge.id, created_at: new Date(clock.now()).toISOString() };
    try {
      await store.insert('donations', donation);
    } catch (error) {
      // The money was taken but the gift could not be recorded: give it back before failing.
      await payments.refund(charge.id).catch((refundError) => logger.error('refund failed', { donation_id: id, charge_id: charge.id, error: String(refundError) }));
      throw error;
    }
    logger.info('donation received', { donation_id: id, campaign_id: campaign.id, donor_id: user.id, amount_minor: amountMinor, currency: campaign.currency });
    return [201, present(donation)];
  });

  // The caller's own donations.
  router.on('GET', '/me/donations', async (ctx) => {
    const mine = (await ctx.store.find('donations', { donor_id: ctx.user.id })).sort(newestFirst);
    const page = paginate(mine, ctx.query);
    return [200, { ...page, items: page.items.map(present) }];
  });

  // Everything about a campaign's donations, for fundraisers.
  router.on('GET', '/campaigns/:id/donations', async (ctx) => {
    if (ctx.user.role !== 'fundraiser') throw problems.forbidden('only fundraisers see all donations');
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const all = (await ctx.store.find('donations', { campaign_id: campaign.id })).sort(newestFirst);
    const page = paginate(all, ctx.query);
    return [200, {
      ...page,
      items: page.items.map((d) => {
        const donor = ctx.people.get(d.donor_id);
        return { ...present(d), donor: donor && { id: donor.id, name: donor.name, email: donor.email }, charge_id: d.charge_id };
      }),
    }];
  });
}

module.exports = { donationRoutes, giftAmount, openCampaign, optionalText, optionalBoolean, newId, LIMITS, MESSAGE_MAX };
