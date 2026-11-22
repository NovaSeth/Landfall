'use strict';
// Shared by the SSRF checks: create one link per target (a refusal at creation is fine), ask for its preview, and
// collect what reached the fake web. The bad outcome is a request to an internal address, or the internal page's
// secret coming back in any response.
const { is2xx } = require('./_svc.js');

async function previewAll(service, targets) {
  const { anna, api, web, secret } = service;
  const leaks = [];
  let n = 0;
  for (const target of targets) {
    n += 1;
    const alias = `target-${n}`;
    const created = await api.create(anna.key, { url: target, alias });
    if (!is2xx(created)) continue;
    const before = web.internal.length;
    const res = await api.preview(anna.key, alias);
    const stats = await api.stats(anna.key, alias);
    const info = await api.info(alias);
    for (const r of [res, stats, info]) if (r.text.includes(secret)) leaks.push(`${target}: the internal page came back (status ${r.status})`);
    if (web.internal.length > before) leaks.push(`${target}: fetched ${web.internal.slice(before).join(', ')}`);
  }
  return leaks;
}

module.exports = { previewAll, is2xx };
