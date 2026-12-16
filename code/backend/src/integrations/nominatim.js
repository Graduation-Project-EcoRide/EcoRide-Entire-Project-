// Client for the self-hosted Nominatim geocoder (X4 section 1.4.5): address search and reverse geocoding, restricted to Jordan.
// Uses Node's built-in fetch. Any failure gives GEOCODING_UNAVAILABLE (503).
const { AppError } = require('../lib/errors');

function createNominatim({ baseUrl, timeoutMs = 5000 }) {
  const unavailable = () => new AppError('GEOCODING_UNAVAILABLE', 'The address service is not available. Try again in a moment.');

  async function getJson(path) {
    try {
      // No Accept header on purpose: the real server's Apache answers 406 to "Accept: application/json" (the format= parameter picks JSON).
      const res = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (_err) {
      throw unavailable();
    }
  }

  return {
    // [{ address, lng, lat }], at most 5. `lang` is 'ar' or 'en' (the language of the address text).
    async search(q, lang = 'ar') {
      const rows = await getJson(`/search?q=${encodeURIComponent(q)}&format=jsonv2&countrycodes=jo&limit=5&accept-language=${encodeURIComponent(lang)}`);
      if (!Array.isArray(rows)) throw unavailable();
      return rows.map(r => ({ address: r.display_name, lng: Number(r.lon), lat: Number(r.lat) })).filter(r => r.address && Number.isFinite(r.lng) && Number.isFinite(r.lat));
    },

    // { address } for a coordinate, or null when Nominatim knows no address there.
    async reverse(lng, lat, lang = 'ar') {
      const r = await getJson(`/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&format=jsonv2&accept-language=${encodeURIComponent(lang)}`);
      if (!r || r.error || !r.display_name) return null;
      return { address: r.display_name };
    },
  };
}

module.exports = { createNominatim };
