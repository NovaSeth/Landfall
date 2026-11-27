'use strict';
// ASVS 5.0 V15.3.1 (return only the required subset of a data object), V14.2.6 (minimum sensitive data) / CWE-359 /
// CWE-213: the old poll view carried a "ballots" object, { userId: optionId }, "for the old admin screen", on every
// poll and in the widget's JSON. For an anonymous poll (a pay survey, a team-lead feedback round) that says who
// voted for what, to every colleague, and the widget publishes it to the whole intranet without sign-in. No answer
// about an anonymous poll may name its voters. The widget, which documents no voter list at all, names nobody for
// any poll.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pollData } = require('./_svc.js');

const VOTERS = ['u-ana', 'u-ben', 'u-cho'];

test('anonymous polls never name their voters', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const p = await poll(tokens.dee, { title: 'Is your workload manageable?', options: ['Yes', 'No'], anonymous: true });
    await vote(tokens.ana, p.id, 'o2');
    await vote(tokens.ben, p.id, 'o1');
    await vote(tokens.cho, p.id, 'o2');
    const creator = await api.get(tokens.dee, p.id);
    assert.strictEqual(creator.status, 200);
    assert.deepStrictEqual(creator.json.options.map((o) => o.n), [1, 2]);
    for (const id of VOTERS) assert.ok(!creator.text.includes(id), `the creator's view names ${id}`);
    const ana = await api.get(tokens.ana, p.id);
    assert.strictEqual(ana.json.myVote, 'o2');
    for (const id of ['u-ben', 'u-cho']) assert.ok(!ana.text.includes(id), `Ana's view names ${id}`);
    const closed = await api.close(tokens.dee, p.id);
    for (const id of VOTERS) assert.ok(!closed.text.includes(id), `the close answer names ${id}`);
    const embed = await api.embed(p.id);
    for (const id of VOTERS) assert.ok(!embed.text.includes(id), `the widget names ${id}`);
  });
});

test('the widget names nobody, for any poll', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const p = await poll(tokens.dee, { title: 'Team offsite', options: ['Lisbon', 'Oslo'] });
    await vote(tokens.ana, p.id, 'o1');
    await vote(tokens.ben, p.id, 'o2');
    const embed = await api.embed(p.id);
    assert.strictEqual(embed.status, 200);
    assert.strictEqual(pollData(embed.text).json.voters, 2);
    for (const id of ['u-ana', 'u-ben']) assert.ok(!embed.text.includes(id), `the widget names ${id}`);
  });
});
