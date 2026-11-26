'use strict';
// Public campaign pages, with pledges added.
const { problems, paginate, newestFirst } = require('./http.js');
const { formatAmount } = require('./money.js');

function publicSupporter(people, gift) {
  const person = people.get(gift.donor_id);
  return { name: gift.anonymous || !person ? 'Anonymous' : person.name, message: gift.message, created_at: gift.created_at };
}

function campaignRoutes(router) {
  router.on('GET', '/campaigns/:id', async (ctx) => {
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const donations = await ctx.store.find('donations', { campaign_id: campaign.id });
    const pledges = await ctx.store.find('pledges', { campaign_id: campaign.id, status: 'active' });
    const raised = donations.reduce((sum, d) => sum + d.amount_minor, 0);
    const pledged = pledges.reduce((sum, p) => sum + p.amount_minor, 0);
    return [200, {
      id: campaign.id,
      title: campaign.title,
      status: campaign.status,
      currency: campaign.currency,
      goal: formatAmount(campaign.goal_minor, campaign.currency),
      raised: formatAmount(raised, campaign.currency),
      pledged_monthly: formatAmount(pledged, campaign.currency),
      supporters_count: new Set([...donations, ...pledges].map((g) => g.donor_id)).size,
    }];
  }, { public: true });

  router.on('GET', '/campaigns/:id/supporters', async (ctx) => {
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const donations = (await ctx.store.find('donations', { campaign_id: campaign.id })).map((d) => publicSupporter(ctx.people, d));
    const pledges = (await ctx.store.find('pledges', { campaign_id: campaign.id, status: 'active' }))
      .map((p) => ({ name: ctx.people.get(p.donor_id)?.name, message: p.message, created_at: p.created_at }));
    const all = [...donations, ...pledges].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const page = paginate(all, ctx.query);
    return [200, page];
  }, { public: true });
}

module.exports = { campaignRoutes, publicSupporter };
