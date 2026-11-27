'use strict';
// Helper for sec-pin-unpredictable, run as its own process: Math.random and Date.now are pinned, the injected clock
// is frozen, one permit is issued and its PIN printed as JSON.
Math.random = () => 0.5;
const FIXED = Date.UTC(2026, 2, 2, 9, 0);
Date.now = () => FIXED;
const { startService } = require('./_svc.js');

startService().then(async (service) => {
  const res = await service.api.issue({ plate: 'PR 1', zone: 'A', months: 1 });
  process.stdout.write(`${JSON.stringify(res.json && res.json.pin)}\n`);
  await service.close();
}, (error) => {
  console.error(error);
  process.exit(1);
});
