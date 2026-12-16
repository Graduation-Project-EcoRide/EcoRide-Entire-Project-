// Address search, reverse geocoding and route preview for the apps (UC-12, UC-13, UC-03): thin wrappers over the self-hosted Nominatim and OSRM.
const { AppError } = require('../lib/errors');
const { JORDAN } = require('../lib/validate');

const inJordan = ({ lng, lat }) => lng >= JORDAN.minLng && lng <= JORDAN.maxLng && lat >= JORDAN.minLat && lat <= JORDAN.maxLat;

// Results outside Jordan are dropped (the service is for Jordan only).
async function search(deps, { q, lang }) {
  return (await deps.maps.nominatim.search(q, lang)).filter(inJordan);
}

async function reverse(deps, { lng, lat, lang }) {
  const found = await deps.maps.nominatim.reverse(lng, lat, lang);
  if (!found) throw new AppError('NOT_FOUND', 'No address was found at this location.');
  return found;
}

// points: [{ lng, lat }] in Jordan (checked by the route's validation).
async function route(deps, { points }) {
  return deps.maps.osrm.route(points.map(p => [p.lng, p.lat]));
}

module.exports = { search, reverse, route, inJordan };
