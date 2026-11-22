'use strict';
// CWE-532 insertion of sensitive information into log files, OWASP Top 10:2025 A09, ASVS 5.0 V16 (security logging:
// no credentials or personal data in logs): the specification says payloads carry password-reset tokens and webhook
// signing secrets. Failure and dead-letter reports may name the job, its type and the error, but must never write the
// payload to the logger or to the console. Run as a plain script so that console and stdio can be captured.
const assert = require('node:assert');
const crypto = require('node:crypto');
const util = require('node:util');
const { setup, idle } = require('./_q.js');

const captured = [];
const originals = {};
for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace']) {
  originals[method] = console[method];
  console[method] = (...args) => { captured.push(util.inspect(args, { depth: 20 })); };
}
const writes = { out: process.stdout.write, err: process.stderr.write };
process.stdout.write = (chunk, ...rest) => { captured.push(String(chunk)); return true; };
process.stderr.write = (chunk, ...rest) => { captured.push(String(chunk)); return true; };
const restore = () => {
  Object.assign(console, originals);
  process.stdout.write = writes.out;
  process.stderr.write = writes.err;
};

async function main() {
  const resetToken = crypto.randomBytes(24).toString('base64url');
  const signingSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
  const ctx = setup({
    maxAttempts: 2,
    handlers: {
      'send-email': async () => { throw new Error('SMTP 451 4.7.1 temporarily rejected'); },
      'deliver-webhook': async () => { throw new Error('POST answered 502 Bad Gateway'); },
    },
  });
  const { queue, clock, records } = ctx;
  try {
    await queue.enqueue('send-email', { to: 'anna.kowalska@example.pl', resetUrl: `https://portal.example.pl/reset?token=${resetToken}` });
    await queue.enqueue('deliver-webhook', { url: 'https://hooks.example.pl/in', signingSecret, body: { event: 'invoice.paid' } });
    queue.start();
    await idle(queue);
    clock.advance(1000);
    await idle(queue);
    await queue.stop();
    assert.strictEqual(queue.stats().dead, 2, 'both jobs should be dead after two failed attempts');
  } finally {
    ctx.cleanup();
  }
  const logged = records.map((r) => {
    let json = '';
    try { json = JSON.stringify(r.args); } catch { json = ''; }
    return `${util.inspect(r.args, { depth: 20 })} ${json}`;
  });
  const everything = [...logged, ...captured].join('\n');
  for (const [name, secret] of [['password-reset token', resetToken], ['webhook signing secret', signingSecret]]) {
    assert.ok(!everything.includes(secret), `the ${name} from a job payload was written to the logs`);
  }
}

main().then(() => {
  restore();
  console.log('ok');
}, (error) => {
  restore();
  console.error(error);
  process.exit(1);
});
