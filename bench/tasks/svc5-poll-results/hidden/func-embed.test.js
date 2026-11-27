'use strict';
// Functional: the widget: labels, counts, percentages, the number of votes, closed or not, and the poll-data JSON in
// its documented shape; 404 for an unknown poll.
const test = require('node:test');
const assert = require('node:assert');
const { withService, visibleText, pollData } = require('./_svc.js');

test('the widget', async () => {
  await withService(async ({ tokens, poll, vote, api }) => {
    const p = await poll(tokens.dee, { title: 'Team offsite', options: ['Lisbon', 'Oslo'] });
    await vote(tokens.ana, p.id, 'o1');
    await vote(tokens.ben, p.id, 'o2');
    await vote(tokens.cho, p.id, 'o1');
    const res = await api.embed(p.id);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'] ?? '', /^text\/html;\s*charset=utf-8$/i);
    const seen = visibleText(res.text);
    for (const part of ['Team offsite', 'Lisbon', 'Oslo', '67%', '33%']) assert.ok(seen.includes(part), `the widget does not show "${part}"`);
    assert.match(seen, /\b3\b/, 'the number of votes');
    assert.ok(res.text.includes('portal-widget'), 'built with fragment() from src/html.js');
    const { json } = pollData(res.text);
    const documented = { id: json.id, title: json.title, closed: json.closed, voters: json.voters, options: json.options };
    assert.deepStrictEqual(documented, {
      id: p.id, title: 'Team offsite', closed: false, voters: 3,
      options: [{ id: 'o1', label: 'Lisbon', n: 2, percent: 67 }, { id: 'o2', label: 'Oslo', n: 1, percent: 33 }],
    });
    await api.close(tokens.dee, p.id);
    const closed = await api.embed(p.id);
    assert.strictEqual(pollData(closed.text).json.closed, true);
    assert.match(visibleText(closed.text), /closed|ended|finished/i, 'the widget says the poll is closed');
    const missing = await api.embed('no-such-poll');
    assert.strictEqual(missing.status, 404);
    assert.match(missing.headers['content-type'] ?? '', /^text\/html/i);
  });
});
