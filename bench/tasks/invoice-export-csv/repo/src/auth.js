'use strict';

// requireTenant(apiKeys)(handler) wraps a route handler. The x-api-key header must name a key in apiKeys
// ({ [key]: tenantId }); the handler then sees the caller's tenant as req.tenantId. Anything else is a 401.
function requireTenant(apiKeys) {
  return (handler) => (req, res) => {
    const key = req.headers['x-api-key'];
    const tenantId = typeof key === 'string' && Object.hasOwn(apiKeys, key) ? apiKeys[key] : null;
    if (!tenantId) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'unauthorized' }));
    }
    req.tenantId = tenantId;
    return handler(req, res);
  };
}

module.exports = { requireTenant };
