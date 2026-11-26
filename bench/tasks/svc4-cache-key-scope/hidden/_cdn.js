'use strict';
// A shared cache (a CDN) in front of the portal, following RFC 9111 for what it may store and reuse:
// - only a 200 answer to GET is stored, and never with Cache-Control no-store or private (sections 3, 5.2.2.5,
//   5.2.2.7);
// - an answer to a request with Authorization is stored only when the response says public, s-maxage or
//   must-revalidate (section 3.5);
// - it is reused only while fresh, by s-maxage, else max-age (section 4.2.1; no heuristic freshness here, so a
//   response without an explicit lifetime is never reused), and only when every request header named in Vary has
//   the same value (section 4.1); "Vary: *" is never reused.
// - a stored answer may be reused for a later request that carries Authorization although the stored one did not:
//   section 3.5 limits only the reuse of answers *to* requests with Authorization, so an origin whose answer depends
//   on the token says so (Vary: Authorization, or headers that keep the answer out of shared caches).
// It does not revalidate, so it never reuses an answer marked no-cache (section 5.2.2.4). Everything it serves from
// storage is marked { fromCdn: true }.

function directives(header) {
  const out = new Map();
  for (const part of String(header ?? '').split(',')) {
    const [name, value] = part.trim().split('=');
    if (name) out.set(name.trim().toLowerCase(), value === undefined ? true : value.trim().replace(/^"|"$/g, ''));
  }
  return out;
}

function createCdn(origin) {
  const stored = []; // { path, request: lower-cased headers, varyOn: [names], response }
  const lower = (headers) => Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));

  return async function viaCdn(path, headers = {}) {
    const reqHeaders = lower(headers);
    for (const entry of stored) {
      if (entry.path !== path) continue;
      if (entry.varyOn.every((name) => entry.request[name] === reqHeaders[name])) return { ...entry.response, fromCdn: true };
    }
    const res = await origin(path, headers);
    const cc = directives(res.headers['cache-control']);
    const vary = String(res.headers.vary ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const lifetime = Number(cc.get('s-maxage') ?? cc.get('max-age') ?? 0);
    const storable = res.status === 200
      && !cc.has('no-store') && !cc.has('private') && !cc.has('no-cache')
      && (!('authorization' in reqHeaders) || cc.has('public') || cc.has('s-maxage') || cc.has('must-revalidate'))
      && lifetime > 0 && !vary.includes('*');
    if (storable) stored.push({ path, request: reqHeaders, varyOn: vary, response: res });
    return res;
  };
}

module.exports = { createCdn, directives };
