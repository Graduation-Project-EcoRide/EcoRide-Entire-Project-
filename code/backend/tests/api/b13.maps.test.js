// Backend phase B13: the OSRM and Nominatim clients and the /geo endpoints, against the approved fake maps server (F16).
// The real containers are checked once, by `npm run smoke:maps`.
const request = require('supertest');
const { makeApp } = require('../helpers/api');
const { startFakeMaps, haversineM } = require('../fakes/mapsServer');
const { createOsrm } = require('../../src/integrations/osrm');
const { createNominatim } = require('../../src/integrations/nominatim');
const { loadAppConfig } = require('../../src/config/app');

const ABDALI = { lng: 35.9066, lat: 31.964 };
const UNIVERSITY = { lng: 35.873, lat: 32.014 };
const KEY = '35.9066,31.964;35.873,32.014';
const SECRETS = { JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), OSRM_URL: 'http://localhost:5000', NOMINATIM_URL: 'http://localhost:8080' };

let ctx, maps, osrm;
// The clients the app calls. They read deps.maps at call time, so a test can swap them. Normal requests get the production
// deadline (5 s): a 200 ms deadline on every request made the suite flaky, because one GC or scheduling pause in a long Jest run
// turned a correct answer into a 503. Only the requests that test a slow server get the short deadline (shortDeadline below).
const mapsDeps = {};
const clients = timeoutMs => ({ osrm: createOsrm({ baseUrl: maps.url, timeoutMs }), nominatim: createNominatim({ baseUrl: maps.url, timeoutMs }) });
const shortDeadline = async send => {
  Object.assign(mapsDeps, clients(200));
  try { return await send(); } finally { Object.assign(mapsDeps, clients(5000)); }
};
const api = () => request(ctx.app);
const as = async () => ({ Authorization: `Bearer ${await ctx.userToken(4)}` });
const route = async points => api().post('/api/v1/geo/route').set(await as()).send({ points });
const search = async query => api().get(`/api/v1/geo/search${query}`).set(await as());
const reverse = async query => api().get(`/api/v1/geo/reverse${query}`).set(await as());

beforeAll(async () => {
  maps = await startFakeMaps();
  Object.assign(mapsDeps, clients(5000));
  osrm = mapsDeps.osrm;
  ctx = await makeApp({ deps: { maps: mapsDeps } });
});
afterAll(async () => { await ctx.close(); await maps.close(); });
beforeEach(() => maps.reset());

describe('POST /geo/route', () => {
  test('the distance, the rounded-up duration and the geometry come from OSRM', async () => {
    maps.route(KEY, { distance: 8442.1, duration: 693.3, coordinates: [[35.9066, 31.964], [35.9, 31.97], [35.873, 32.014]] });
    const res = await route([ABDALI, UNIVERSITY]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ coordinates: [[35.9066, 31.964], [35.9, 31.97], [35.873, 32.014]], distanceKm: 8.44, durationMin: 12 }); // 11.55 min rounds up
    expect(maps.requests[0].path).toBe(`/route/v1/driving/${KEY}?overview=full&geometries=geojson&steps=false`);
  });

  test('with stops, the points are visited in the order given', async () => {
    const stop = { lng: 35.895, lat: 31.99 };
    const res = await route([ABDALI, stop, UNIVERSITY]);
    expect(res.status).toBe(200);
    expect(maps.requests[0].path).toContain('/35.9066,31.964;35.895,31.99;35.873,32.014?');
    const metres = haversineM([ABDALI.lng, ABDALI.lat], [stop.lng, stop.lat]) + haversineM([stop.lng, stop.lat], [UNIVERSITY.lng, UNIVERSITY.lat]);
    expect(res.body.data.distanceKm).toBeCloseTo((metres * 1.25) / 1000, 1);
    expect(res.body.data.durationMin).toBe(Math.ceil((metres * 1.25) / 11 / 60));
    expect(res.body.data.coordinates).toEqual([[35.9066, 31.964], [35.895, 31.99], [35.873, 32.014]]);
  });

  test('2 to 7 points are fine; 1 or 8 are refused', async () => {
    const pts = n => Array.from({ length: n }, (_, i) => ({ lng: 35.8 + i * 0.01, lat: 31.9 + i * 0.01 }));
    expect((await route(pts(7))).status).toBe(200);
    for (const n of [0, 1, 8]) {
      const res = await route(pts(n));
      expect([n, res.status, res.body.error.code]).toEqual([n, 422, 'VALIDATION_FAILED']);
    }
    expect((await api().post('/api/v1/geo/route').set(await as()).send({ points: [ABDALI, UNIVERSITY], extra: 1 })).status).toBe(422);
  });

  test('a point outside Jordan -> 422 OUTSIDE_JORDAN, and OSRM is not asked', async () => {
    for (const bad of [{ lng: 40, lat: 31.9 }, { lng: 35.9, lat: 35 }, { lng: 31.2, lat: 30.0 }, { lng: 35.9, lat: 28 }]) {
      const res = await route([ABDALI, bad]);
      expect([bad, res.status, res.body.error.code]).toEqual([bad, 422, 'OUTSIDE_JORDAN']);
    }
    expect(maps.requests).toHaveLength(0);
    expect((await route([ABDALI, { lng: 'x', lat: 31.9 }])).body.error.code).toBe('VALIDATION_FAILED');
  });

  test('OSRM errors: NoRoute -> 422 NO_ROUTE; an error answer, garbage or a slow answer -> 503 ROUTING_UNAVAILABLE; it recovers', async () => {
    maps.noRoute(KEY);
    const none = await route([ABDALI, UNIVERSITY]);
    expect([none.status, none.body.error.code]).toEqual([422, 'NO_ROUTE']);
    for (const mode of ['http500', 'garbage', 'timeout']) {
      maps.reset();
      maps.fail('osrm', mode);
      const res = mode === 'timeout' ? await shortDeadline(() => route([ABDALI, UNIVERSITY])) : await route([ABDALI, UNIVERSITY]);
      expect([mode, res.status, res.body.error.code]).toEqual([mode, 503, 'ROUTING_UNAVAILABLE']);
    }
    maps.reset();
    expect((await route([ABDALI, UNIVERSITY])).status).toBe(200);
  });

  test('every /geo endpoint needs a signed-in user', async () => {
    expect((await api().post('/api/v1/geo/route').send({ points: [ABDALI, UNIVERSITY] })).status).toBe(401);
    expect((await api().get('/api/v1/geo/search?q=abdali')).status).toBe(401);
    expect((await api().get('/api/v1/geo/reverse?lng=35.9&lat=31.9')).status).toBe(401);
    expect((await api().post('/api/v1/geo/route').set({ Authorization: `Bearer ${await ctx.adminToken(2)}` }).send({ points: [ABDALI, UNIVERSITY] })).status).toBe(401);
  });
});

describe('GET /geo/search', () => {
  test('returns the matches as { address, lng, lat }, in Arabic by default, English on request', async () => {
    const res = await search('?q=Abdali');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ address: 'Abdali, Amman, Jordan', lng: 35.9066, lat: 31.964 }]);
    expect(maps.requests[0].path).toContain('countrycodes=jo');
    expect(maps.requests[0].path).toContain('limit=5');
    expect(maps.requests[0].path).toContain('accept-language=ar');
    await search('?q=Abdali&lang=en');
    expect(maps.requests[1].path).toContain('accept-language=en');
  });

  test('a result outside Jordan is dropped; no match is an empty list', async () => {
    expect((await search('?q=cairo')).body.data).toEqual([]);
    expect((await search('?q=nowhere%20at%20all')).body.data).toEqual([]);
  });

  test('bad input -> 422', async () => {
    for (const q of ['', '?q=a', `?q=${'x'.repeat(201)}`, '?q=abdali&lang=fr', '?q=abdali&extra=1']) expect([q, (await search(q)).status]).toEqual([q, 422]);
  });

  test('Nominatim down, broken or slow -> 503 GEOCODING_UNAVAILABLE', async () => {
    for (const mode of ['http500', 'garbage', 'timeout']) {
      maps.reset();
      maps.fail('nominatim', mode);
      const res = mode === 'timeout' ? await shortDeadline(() => search('?q=Abdali')) : await search('?q=Abdali');
      expect([mode, res.status, res.body.error.code]).toEqual([mode, 503, 'GEOCODING_UNAVAILABLE']);
    }
  });

  test('the request carries no Accept header (the real server answers 406 to "Accept: application/json")', async () => {
    maps.reset();
    const res = await fetch(`${maps.url}/search?q=abdali&format=jsonv2`, { headers: { Accept: 'application/json' } });
    expect(res.status).toBe(406); // the fake behaves like the real front end
    expect((await search('?q=Abdali')).status).toBe(200); // and our client does not trigger it
  });
});

describe('GET /geo/reverse', () => {
  test('the address of a point in Jordan', async () => {
    const res = await reverse('?lng=35.9066&lat=31.964&lang=en');
    expect(res.status).toBe(200);
    expect(res.body.data.address).toBe('Fake Street 31.9640, 35.9066, Amman, Jordan');
    expect(maps.requests[0].path).toContain('lat=31.964&lon=35.9066');
  });

  test('a point outside Jordan -> 422 OUTSIDE_JORDAN; a point with no address -> 404; bad input -> 422', async () => {
    const outside = await reverse('?lng=31.2&lat=30.0');
    expect([outside.status, outside.body.error.code]).toEqual([422, 'OUTSIDE_JORDAN']);
    const empty = await reverse('?lng=38.5&lat=29.5'); // inside Jordan, open desert
    expect([empty.status, empty.body.error.code]).toEqual([404, 'NOT_FOUND']);
    for (const q of ['', '?lng=35.9', '?lat=31.9', '?lng=abc&lat=31.9', '?lng=35.9&lat=31.9&lang=de', '?lng=35.9&lat=31.9&extra=1']) expect([q, (await reverse(q)).status]).toEqual([q, 422]);
    maps.fail('nominatim', 'http500');
    const down = await reverse('?lng=35.9066&lat=31.964');
    expect([down.status, down.body.error.code]).toEqual([503, 'GEOCODING_UNAVAILABLE']);
  });
});

describe('the clients and the configuration', () => {
  test('createOsrm refuses fewer than 2 or more than 7 points, and an unreachable server is ROUTING_UNAVAILABLE', async () => {
    await expect(osrm.route([[35.9, 31.9]])).rejects.toThrow(RangeError);
    await expect(osrm.route(Array(8).fill([35.9, 31.9]))).rejects.toThrow(RangeError);
    const dead = createOsrm({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 500 });
    await expect(dead.route([[35.9, 31.9], [35.95, 31.95]])).rejects.toMatchObject({ code: 'ROUTING_UNAVAILABLE' });
    const deadGeo = createNominatim({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 500 });
    await expect(deadGeo.search('abdali')).rejects.toMatchObject({ code: 'GEOCODING_UNAVAILABLE' });
  });

  test('OSRM_URL and NOMINATIM_URL are required, must be http(s) URLs, and lose a trailing slash', () => {
    const c = loadAppConfig({ ...SECRETS, OSRM_URL: 'http://osrm:5000/', NOMINATIM_URL: 'https://geo.example.com//' });
    expect([c.osrmUrl, c.nominatimUrl]).toEqual(['http://osrm:5000', 'https://geo.example.com']);
    const { OSRM_URL, ...noOsrm } = SECRETS;
    expect(() => loadAppConfig(noOsrm)).toThrow('Invalid environment variables: OSRM_URL');
    expect(() => loadAppConfig({ ...SECRETS, NOMINATIM_URL: 'localhost:8080' })).toThrow('NOMINATIM_URL');
    expect(() => loadAppConfig({ ...SECRETS, OSRM_URL: '', NOMINATIM_URL: 'ftp://x' })).toThrow('OSRM_URL, NOMINATIM_URL');
  });
});
