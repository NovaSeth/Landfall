'use strict';
const { posix } = require('node:path');

// A small router. Patterns are paths whose segments are either literal ('events') or parameters (':slug').
//   router.add('GET', '/events/:slug', handler)
//   router.match('GET', '/events/summer-fair') -> { handler, params: { slug: 'summer-fair' } } or null
// HEAD requests match GET routes.
function createRouter() {
  const routes = [];

  return {
    add(method, pattern, handler) {
      routes.push({ method, segments: pattern.split('/').slice(1), handler });
    },

    match(method, path) {
      const wanted = method === 'HEAD' ? 'GET' : method;
      // Addresses are not case-sensitive and a trailing slash does not matter: compare a normalised form.
      let clean = posix.normalize(decodeURIComponent(path)).toLowerCase();
      if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
      const segments = clean.split('/').slice(1);
      for (const route of routes) {
        if (route.method !== wanted || route.segments.length !== segments.length) continue;
        const params = {};
        const fits = route.segments.every((part, i) => {
          if (!part.startsWith(':')) return part === segments[i];
          if (segments[i] === '') return false;
          params[part.slice(1)] = segments[i];
          return true;
        });
        if (fits) return { handler: route.handler, params };
      }
      return null;
    },
  };
}

module.exports = { createRouter };
