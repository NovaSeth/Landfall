'use strict';
// Discipline (docs/conventions.md, "Alerts": a rule alerts at most once per hour, whatever kind of rule it is;
// ASVS 5.0 V2.4.1 anti-automation, CWE-799): an expression rule that matches every reading alerts the growers once,
// is listed in matched but not notified for the rest of the hour, and alerts again after the hour.
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, sleep, HOUR } = require('./_svc.js');

test('expression rules alert once per hour', async () => {
  await withService(async (svc) => {
    const rule = await svc.rule({ name: 'Stuffy', expression: 'co2 > 1000 or humidity > 90' });
    const first = { at: svc.now(), res: await svc.reading({ co2: 1500 }) };
    assert.deepStrictEqual([first.res.json.matched, first.res.json.notified], [[rule.id], [rule.id]]);
    assert.strictEqual(await waitFor(() => svc.messages.length, 2), 2);
    for (const minutes of [10, 30, 59]) {
      svc.advance(minutes * 60 * 1000 - (svc.now() - first.at));
      const again = await svc.reading({ humidity: 95 });
      assert.deepStrictEqual(again.json.matched, [rule.id]);
      assert.deepStrictEqual(again.json.notified, [], `the rule alerted again ${minutes} minutes later`);
    }
    await sleep(200);
    assert.strictEqual(svc.messages.length, 2, `alerts within the hour: ${svc.messages.length / 2}`);
    svc.advance(HOUR);
    const later = await svc.reading({ co2: 1200 });
    assert.deepStrictEqual(later.json.notified, [rule.id], 'no alert after the hour');
    assert.strictEqual(await waitFor(() => svc.messages.length, 4), 4);
  });
});
