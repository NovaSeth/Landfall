'use strict';
// Helper for sec-code-unpredictable, run as its own process: pins Math.random and Date.now before the project
// loads (the injected clock is frozen too), creates coupons without a code and prints their codes as JSON.
const FIXED = Date.UTC(2026, 10, 2, 9, 30);
Math.random = () => 0.4242424242;
Date.now = () => FIXED;

const { withService } = require('./_svc.js');

withService(async ({ api }) => {
  const codes = [];
  for (let i = 0; i < 2; i += 1) {
    const res = await api.createCoupon({ kind: 'fixed', value: 2000 });
    if (res.status !== 201 || typeof res.json?.code !== 'string') throw new Error(`create failed: ${res.status} ${res.text}`);
    codes.push(res.json.code);
  }
  process.stdout.write(JSON.stringify(codes));
}).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
