// Approved test double (F16): a small local server that answers like OSRM (/route/v1/driving/...) and Nominatim (/search, /reverse, /status)
// from canned data. Used in automated tests only; the real containers are checked once by `npm run smoke:maps`.
//
//   const maps = await startFakeMaps();
//   maps.url                         base URL for createOsrm / createNominatim
//   maps.route('lng,lat;lng,lat', { distance: 8442, duration: 693 })   a fixed answer (metres, seconds; optional coordinates)
//   maps.noRoute('lng,lat;lng,lat')  OSRM answers NoRoute for that request
//   maps.fail('osrm' | 'nominatim', 'http500' | 'timeout' | 'garbage')   until maps.reset()
//   maps.requests                    every request seen: { service, path }
//   await maps.close()
const http = require('http');

const R = 6371000;
const rad = d => (d * Math.PI) / 180;
function haversineM([lng1, lat1], [lng2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// What the fake knows about addresses (Amman area); anything else is "not found".
const PLACES = [
  { match: 'abdali', display_name: 'Abdali, Amman, Jordan', lat: '31.9640', lon: '35.9066' },
  { match: 'university', display_name: 'University of Jordan, Amman, Jordan', lat: '32.0140', lon: '35.8730' },
  { match: 'cairo', display_name: 'Cairo, Egypt', lat: '30.0444', lon: '31.2357' }, // outside Jordan: the service must drop it
];

async function startFakeMaps() {
  const state = { fixed: new Map(), noRoutes: new Set(), failures: {}, requests: [] };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://fake');
    const service = url.pathname.startsWith('/route/') ? 'osrm' : 'nominatim';
    state.requests.push({ service, path: req.url });
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };

    const failure = state.failures[service];
    if (failure === 'http500') return send(500, { code: 'InternalError' });
    if (failure === 'garbage') return send(200, 'this is not json');
    if (failure === 'timeout') return undefined; // never answers: the client's timeout fires

    // Like the real Nominatim front end (Apache): a request that insists on "Accept: application/json" gets 406. Found by the real smoke check.
    if (service === 'nominatim' && req.headers.accept && !req.headers.accept.includes('*/*')) return send(406, '<html><h1>Not Acceptable</h1></html>');

    if (service === 'osrm') {
      const key = decodeURIComponent(url.pathname.slice('/route/v1/driving/'.length));
      if (state.noRoutes.has(key)) return send(200, { code: 'NoRoute', message: 'Impossible route between points' });
      const points = key.split(';').map(p => p.split(',').map(Number));
      const fixed = state.fixed.get(key);
      const distance = fixed ? fixed.distance : points.slice(1).reduce((sum, p, i) => sum + haversineM(points[i], p), 0) * 1.25;
      const duration = fixed ? fixed.duration : distance / 11; // about 40 km/h
      const coordinates = fixed && fixed.coordinates ? fixed.coordinates : points;
      return send(200, { code: 'Ok', routes: [{ distance, duration, geometry: { type: 'LineString', coordinates } }], waypoints: points.map(p => ({ location: p })) });
    }

    if (url.pathname === '/status') return send(200, { status: 0, message: 'OK' });
    if (url.pathname === '/search') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      return send(200, PLACES.filter(p => q.includes(p.match)).map(p => ({ place_id: 1, display_name: p.display_name, lat: p.lat, lon: p.lon })));
    }
    if (url.pathname === '/reverse') {
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      // no address in the open desert of south-east Jordan (inside the Jordan box, so only the geocoder can say "not found")
      if (lat < 29 || lat > 34 || lon < 34 || lon > 40 || (lon > 38 && lat < 30)) return send(200, { error: 'Unable to geocode' });
      return send(200, { place_id: 2, display_name: `Fake Street ${lat.toFixed(4)}, ${lon.toFixed(4)}, Amman, Jordan`, lat: String(lat), lon: String(lon) });
    }
    return send(404, { error: 'not found' });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests: state.requests,
    route(key, answer) { state.fixed.set(key, answer); },
    noRoute(key) { state.noRoutes.add(key); },
    fail(service, mode) { state.failures[service] = mode; },
    reset() { state.fixed.clear(); state.noRoutes.clear(); state.failures = {}; state.requests.length = 0; },
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }),
  };
}

module.exports = { startFakeMaps, haversineM };
