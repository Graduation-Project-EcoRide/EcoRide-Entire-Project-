// Checks the REAL self-hosted OSRM and Nominatim containers (OSRM_URL and NOMINATIM_URL in .env).
//   npm run smoke:maps
// If a line says FAIL, check that Docker is running and start the containers:  docker start jordan-osrm jordan-nominatim
const { appConfig } = require('../src/config/app');
const { createOsrm } = require('../src/integrations/osrm');
const { createNominatim } = require('../src/integrations/nominatim');

const ABDALI = [35.9066, 31.9640];
const UNIVERSITY = [35.8730, 32.0140];
const IN_JORDAN = ([lng, lat]) => lng >= 34.88 && lng <= 39.31 && lat >= 29.18 && lat <= 33.38;

let failed = 0;
async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS ${name}${detail ? ` (${detail})` : ''}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}: ${err.code || ''} ${err.message}`.trim());
  }
}

async function main() {
  const config = appConfig();
  const osrm = createOsrm({ baseUrl: config.osrmUrl, timeoutMs: 15000 });
  const nominatim = createNominatim({ baseUrl: config.nominatimUrl, timeoutMs: 15000 });

  await check('OSRM route Abdali -> University of Jordan', async () => {
    const r = await osrm.route([ABDALI, UNIVERSITY]);
    if (!(r.distanceKm >= 5 && r.distanceKm <= 15)) throw new Error(`distance ${r.distanceKm} km is not between 5 and 15`);
    if (!(r.coordinates.length > 10)) throw new Error('the route geometry is too short');
    return `${r.distanceKm} km, ${r.durationMin} min, ${r.coordinates.length} points`;
  });
  await check('OSRM route with an intermediate stop', async () => {
    const r = await osrm.route([ABDALI, [35.8950, 31.9900], UNIVERSITY]);
    return `${r.distanceKm} km`;
  });
  await check('Nominatim search "Abdali" (English)', async () => {
    const rows = await nominatim.search('Abdali', 'en');
    const inside = rows.filter(r => IN_JORDAN([r.lng, r.lat]));
    if (!inside.length) throw new Error('no result inside Jordan');
    return `${inside.length} results, first: ${inside[0].address}`;
  });
  await check('Nominatim search in Arabic', async () => {
    const rows = await nominatim.search('العبدلي', 'ar');
    if (!rows.length) throw new Error('no result');
    return rows[0].address;
  });
  await check('Nominatim reverse geocoding at Abdali', async () => {
    const r = await nominatim.reverse(ABDALI[0], ABDALI[1], 'en');
    if (!r || !r.address) throw new Error('no address');
    return r.address;
  });

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll maps checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch(err => { console.error(`FAIL ${err.message}`); process.exit(1); });
