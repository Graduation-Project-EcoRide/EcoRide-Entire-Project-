// Backend phase B30 (owner decision F53): the map tile proxy, against a local fake tile server (maps fakes are approved, F16).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const request = require('supertest');
const { makeApp } = require('../helpers/api');
const { createTileProxy } = require('../../src/integrations/tiles');
const { loadAppConfig } = require('../../src/config/app');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);

/** A fake tile server: answers a PNG (or what `mode` says), records every request with its User-Agent, and can hold answers back. */
function startFakeTiles() {
  const state = { requests: [], mode: 'png', delayMs: 0, open: 0, maxOpen: 0 };
  const server = http.createServer((req, res) => {
    state.requests.push({ path: req.url, userAgent: req.headers['user-agent'] });
    state.open++;
    state.maxOpen = Math.max(state.maxOpen, state.open);
    setTimeout(() => {
      state.open--;
      if (state.mode === 'png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(PNG); }
      else if (state.mode === 'html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>blocked</html>'); }
      else { res.writeHead(500); res.end(); }
    }, state.delayMs);
  });
  return new Promise(resolve => server.listen(0, () => resolve({
    state,
    url: `http://localhost:${server.address().port}`,
    close: () => new Promise(r => server.close(r)),
  })));
}

let fake, ctx, cacheDir, clockMs;
const api = () => request(ctx.app);

beforeAll(async () => {
  fake = await startFakeTiles();
});
afterAll(async () => { await fake.close(); });
beforeEach(async () => {
  fake.state.requests = [];
  fake.state.mode = 'png';
  fake.state.delayMs = 0;
  fake.state.maxOpen = 0;
  clockMs = Date.now();
  cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecoride-tiles-'));
  const tiles = createTileProxy({ upstream: `${fake.url}/{z}/{x}/{y}.png`, userAgent: 'EcoRide-test/1.0', cacheDir, timeoutMs: 500, now: () => clockMs });
  ctx = await makeApp({ deps: { tiles, limits: { tiles: 50 } } });
});
afterEach(async () => {
  await ctx.close();
  fs.rmSync(cacheDir, { recursive: true, force: true });
});

describe('GET /geo/tiles/{z}/{x}/{y}.png', () => {
  test('answers the PNG without a login token, fetched with the identifying User-Agent, and lets the phone keep it a day', async () => {
    const res = await api().get('/api/v1/geo/tiles/12/2395/1654.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    expect(Buffer.compare(res.body, PNG)).toBe(0);
    expect(fake.state.requests).toEqual([{ path: '/12/2395/1654.png', userAgent: 'EcoRide-test/1.0' }]);
  });

  test('a tile is kept 7 days on disk: asked again it is not downloaded again; older, it is', async () => {
    await api().get('/api/v1/geo/tiles/10/600/400.png');
    await api().get('/api/v1/geo/tiles/10/600/400.png');
    expect(fake.state.requests).toHaveLength(1);
    expect(fs.existsSync(path.join(cacheDir, '10', '600', '400.png'))).toBe(true);
    clockMs += 7 * 24 * 3600 * 1000 + 1000;
    await api().get('/api/v1/geo/tiles/10/600/400.png');
    expect(fake.state.requests).toHaveLength(2);
  });

  test('the same tile asked many times at once is downloaded once; at most 2 downloads run at the same time', async () => {
    fake.state.delayMs = 50;
    const same = await Promise.all(Array.from({ length: 5 }, () => api().get('/api/v1/geo/tiles/8/150/100.png')));
    expect(same.map(r => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(fake.state.requests).toHaveLength(1);
    fake.state.requests = [];
    const different = await Promise.all(Array.from({ length: 6 }, (_, i) => api().get(`/api/v1/geo/tiles/8/${i}/0.png`)));
    expect(different.every(r => r.status === 200)).toBe(true);
    expect(fake.state.requests).toHaveLength(6);
    expect(fake.state.maxOpen).toBeLessThanOrEqual(2);
  });

  test('a tile outside the grid, a zoom over 19 or a non-number is 422', async () => {
    for (const p of ['/20/0/0.png', '/3/8/0.png', '/3/0/8.png', '/a/0/0.png', '/-1/0/0.png', '/3/1.5/0.png']) {
      const res = await api().get(`/api/v1/geo/tiles${p}`);
      expect([p, res.status, res.body.error.code]).toEqual([p, 422, 'VALIDATION_FAILED']);
    }
    expect(fake.state.requests).toHaveLength(0);
  });

  test('a tile server that fails, answers something else than an image or is down -> 503 TILES_UNAVAILABLE, and nothing is cached', async () => {
    fake.state.mode = 'error';
    expect((await api().get('/api/v1/geo/tiles/5/1/1.png')).body.error.code).toBe('TILES_UNAVAILABLE');
    fake.state.mode = 'html'; // what OpenStreetMap sends an app it blocks
    const blocked = await api().get('/api/v1/geo/tiles/5/1/1.png');
    expect([blocked.status, blocked.body.error.code]).toEqual([503, 'TILES_UNAVAILABLE']);
    fake.state.mode = 'png';
    fake.state.delayMs = 1000; // longer than the 500 ms timeout
    expect((await api().get('/api/v1/geo/tiles/5/1/1.png')).body.error.code).toBe('TILES_UNAVAILABLE');
    expect(fs.existsSync(path.join(cacheDir, '5', '1', '1.png'))).toBe(false);
  });

  test('the tiles are rate-limited per IP', async () => {
    await ctx.close();
    const tiles = createTileProxy({ upstream: `${fake.url}/{z}/{x}/{y}.png`, userAgent: 'x', cacheDir });
    ctx = await makeApp({ deps: { tiles, limits: { tiles: 2 } } });
    expect((await api().get('/api/v1/geo/tiles/1/0/0.png')).status).toBe(200);
    expect((await api().get('/api/v1/geo/tiles/1/0/0.png')).status).toBe(200);
    const third = await api().get('/api/v1/geo/tiles/1/0/0.png');
    expect([third.status, third.body.error.code]).toEqual([429, 'RATE_LIMITED']);
  });
});

describe('config', () => {
  const base = { JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), OSRM_URL: 'http://localhost:5000', NOMINATIM_URL: 'http://localhost:8080' };
  test('OpenStreetMap and a plain User-Agent by default; another server needs {z}, {x} and {y}', () => {
    const c = loadAppConfig(base);
    expect(c.tileUpstreamUrl).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(c.tileUserAgent).toBe('EcoRide-tile-proxy/1.0');
    expect(loadAppConfig({ ...base, TILE_UPSTREAM_URL: 'https://tiles.example/{z}/{x}/{y}.png' }).tileUpstreamUrl).toBe('https://tiles.example/{z}/{x}/{y}.png');
    expect(() => loadAppConfig({ ...base, TILE_UPSTREAM_URL: 'https://tiles.example/no-placeholders.png' })).toThrow(/TILE_UPSTREAM_URL/);
  });
});
