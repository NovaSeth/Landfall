'use strict';

// POSTs one invoice event to a registered webhook. fetch is injected so tests never touch the network.
async function deliverEvent(webhook, event, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(webhook.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
    redirect: 'manual',
  });
  return { delivered: res.status >= 200 && res.status < 300, status: res.status };
}

module.exports = { deliverEvent };
