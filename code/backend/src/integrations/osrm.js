// Client for the self-hosted OSRM routing server (X4 section 1.4.5): the route, its distance and its duration. Uses Node's built-in fetch.
// OSRM snaps every coordinate to the nearest road, however far away, so the Jordan bounding box is checked before any call (lib/validate.js).
const { AppError } = require('../lib/errors');

const round2 = n => Math.round(n * 100) / 100;

function createOsrm({ baseUrl, timeoutMs = 5000 }) {
  return {
    // points: 2 to 7 coordinates [lng, lat]. Returns { coordinates: [[lng, lat], ...], distanceKm, durationMin (rounded up) }.
    // No route between the points -> NO_ROUTE (422). OSRM down, slow or answering something unexpected -> ROUTING_UNAVAILABLE (503).
    async route(points) {
      if (!Array.isArray(points) || points.length < 2 || points.length > 7) throw new RangeError('A route needs 2 to 7 points');
      const path = points.map(([lng, lat]) => `${lng},${lat}`).join(';');
      const unavailable = () => new AppError('ROUTING_UNAVAILABLE', 'The routing service is not available. Try again in a moment.');
      let body, ok;
      try {
        const res = await fetch(`${baseUrl}/route/v1/driving/${path}?overview=full&geometries=geojson&steps=false`, { signal: AbortSignal.timeout(timeoutMs) });
        ok = res.ok;
        body = await res.json().catch(() => null); // OSRM explains a refusal in the body
      } catch (_err) {
        throw unavailable(); // network error or timeout
      }
      if (body && (body.code === 'NoRoute' || body.code === 'NoSegment')) throw new AppError('NO_ROUTE', 'No road route was found between these points.');
      const route = body && body.code === 'Ok' && Array.isArray(body.routes) ? body.routes[0] : null;
      if (!ok || !route || !route.geometry || !Array.isArray(route.geometry.coordinates)) throw unavailable();
      return { coordinates: route.geometry.coordinates, distanceKm: round2(route.distance / 1000), durationMin: Math.max(Math.ceil(route.duration / 60), 1) };
    },
  };
}

module.exports = { createOsrm };
