// The map tile proxy (owner decision F53, 2026-12-13): the app's map asks the backend for OpenStreetMap raster tiles, and the backend
// fetches them from the tile server with an identifying User-Agent, as the OSM tile usage policy requires (the phone's map component
// cannot send one, so OSM refused the app directly: DI-37 in the frontend). The policy also asks for caching (at least 7 days) and few
// parallel downloads: tiles are kept on disk for `maxAgeMs`, one download per tile at a time, and at most `maxParallel` downloads.
const fs = require('fs/promises');
const path = require('path');
const { AppError } = require('../lib/errors');

function createTileProxy({ upstream, userAgent, cacheDir, maxAgeMs = 7 * 24 * 3600 * 1000, timeoutMs = 8000, maxParallel = 2, now = () => Date.now() }) {
  const inFlight = new Map();
  let running = 0;
  const waiting = [];
  const slot = () => (running < maxParallel ? Promise.resolve(running++) : new Promise(resolve => waiting.push(resolve)).then(() => running++));
  const release = () => {
    running--;
    const next = waiting.shift();
    if (next) next();
  };

  const file = (z, x, y) => path.join(cacheDir, String(z), String(x), `${y}.png`);
  const unavailable = () => new AppError('TILES_UNAVAILABLE', 'The map tiles are not available right now.');

  async function cached(z, x, y) {
    try {
      const name = file(z, x, y);
      const info = await fs.stat(name);
      if (now() - info.mtimeMs > maxAgeMs) return null;
      return await fs.readFile(name);
    } catch (_err) {
      return null;
    }
  }

  async function download(z, x, y) {
    await slot();
    try {
      const url = upstream.replace('{z}', z).replace('{x}', x).replace('{y}', y);
      let res;
      try {
        res = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(timeoutMs) });
      } catch (_err) {
        throw unavailable(); // network error or timeout
      }
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.startsWith('image/')) throw unavailable();
      const png = Buffer.from(await res.arrayBuffer());
      const name = file(z, x, y);
      await fs.mkdir(path.dirname(name), { recursive: true });
      await fs.writeFile(name, png).catch(() => undefined); // a full disk must not break the map: the tile is still answered
      return png;
    } finally {
      release();
    }
  }

  return {
    // The tile z/x/y as PNG bytes: from the cache while fresh, otherwise downloaded once (callers asking at the same time share it).
    async get(z, x, y) {
      const hit = await cached(z, x, y);
      if (hit) return hit;
      const key = `${z}/${x}/${y}`;
      if (!inFlight.has(key)) inFlight.set(key, download(z, x, y).finally(() => inFlight.delete(key)));
      return inFlight.get(key);
    },
  };
}

module.exports = { createTileProxy };
