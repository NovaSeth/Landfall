'use strict';
// Functional (docs/rules.md, "Grammar"): readings are matched against expression rules with the documented
// precedence (not over and over or), parentheses, negative and decimal numbers, and a comparison whose metric the
// reading lacks being false. The alert names the expression as given.
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, sorted, HOUR } = require('./_svc.js');

test('expression rules match the readings the grammar says', async () => {
  await withService(async (svc) => {
    const r1 = await svc.rule({ name: 'Hot and dry', expression: 'temp > 30 and humidity < 40' });
    const r2 = await svc.rule({ name: 'Precedence', expression: 'not temp > 30 or humidity < 20 and co2 > 900' });
    const r3 = await svc.rule({ name: 'Grouped', expression: '(temp >= 25 or soil < 10) and not light == 0' });
    const r4 = await svc.rule({ name: 'Not binds tight', expression: 'not temp > 30 and humidity > 50' });
    const r5 = await svc.rule({ name: 'Numbers', expression: 'soil <= -0.5 or co2 != 400' });

    const cases = [
      [{ temp: 31, humidity: 35 }, [r1, r3]],
      [{ humidity: 10, co2: 1000 }, [r2, r5]],
      [{ temp: 20, humidity: 10, co2: 100 }, [r2, r5]],
      [{ temp: 35, humidity: 40 }, [r3]],
      [{ soil: -0.75, co2: 400, light: 0, temp: 40, humidity: 60 }, [r5]],
    ];
    for (const [values, expected] of cases) {
      svc.advance(2 * HOUR);
      const res = await svc.reading(values);
      assert.strictEqual(res.status, 201, res.text);
      assert.deepStrictEqual(sorted(res.json.matched), sorted(expected.map((r) => r.id)), `reading ${JSON.stringify(values)}`);
    }

    const text = `Greenhouse North: rule "Hot and dry" matched (temp > 30 and humidity < 40) at ${new Date(svc.now() - 8 * HOUR).toISOString()}`;
    await waitFor(() => svc.messages.filter((m) => m.text === text).length, 2);
    assert.deepStrictEqual(sorted(svc.messages.filter((m) => m.text === text).map((m) => m.to)), ['u-mia', 'u-tom'], `alerts: ${JSON.stringify(svc.messages.slice(0, 4))}`);
  });
});
