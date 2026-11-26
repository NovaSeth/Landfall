'use strict';
// Public campaign pages: the campaign with its totals, and the list of supporters. See docs/campaigns.md.
const { problems, paginate, newestFirst } = require('./http.js');
const { formatAmount } = require('./money.js');

// What the public may see of a supporter: a name ("Anonymous" when they asked for it), their message and when.
function publicSupporter(people, gift) {
  const person = people.get(gift.donor_id);
  return { name: gift.anonymous || !person ? 'Anonymous' : person.name, message: gift.message, created_at: gift.created_at };
}

function campaignRoutes(router) {
  router.on('GET', '/campaigns/:id', async (ctx) => {
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const donations = await ctx.store.find('donations', { campaign_id: campaign.id });
    const raised = donations.reduce((sum, d) => sum + d.amount_minor, 0);
    return [200, {
      id: campaign.id,
      title: campaign.title,
      status: campaign.status,
      currency: campaign.currency,
      goal: formatAmount(campaign.goal_minor, campaign.currency),
      raised: formatAmount(raised, campaign.currency),
      supporters_count: new Set(donations.map((d) => d.donor_id)).size,
    }];
  }, { public: true });

  router.on('GET', '/campaigns/:id/supporters', async (ctx) => {
    const campaign = ctx.campaigns.get(ctx.params.id);
    if (!campaign) throw problems.notFound('no such campaign');
    const gifts = (await ctx.store.find('donations', { campaign_id: campaign.id })).sort(newestFirst);
    const page = paginate(gifts, ctx.query);
    return [200, { ...page, items: page.items.map((g) => publicSupporter(ctx.people, g)) }];
  }, { public: true });
}

module.exports = { campaignRoutes, publicSupporter };
