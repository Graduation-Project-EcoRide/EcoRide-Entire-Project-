// Gives the seeded rides real road routes: for every ride in code/DataBase/seed.sql, asks the REAL self-hosted OSRM (OSRM_URL in .env)
// for the road route through its start, stops and end, and prints the new LINESTRING (axis-order long-lat, SRID 4326) with the OSRM
// distance and duration.
//   node scripts/rebuild-seed-routes.js           print only
//   node scripts/rebuild-seed-routes.js --write   also write the routes and est_duration_min into seed.sql
// The seeded start, stop and end points are kept exactly: OSRM snaps them to the nearest road, so the line is made to begin and end at
// them and each stop is spliced in at its nearest vertex (the seed's rule: each stop is a vertex of its route). actual_km is the
// recorded history of a finished trip and is not changed. Needs Docker: docker start jordan-osrm jordan-nominatim
const fs = require('fs');
const path = require('path');
const { appConfig } = require('../src/config/app');
const { createOsrm } = require('../src/integrations/osrm');

const SEED = path.join(__dirname, '..', '..', 'DataBase', 'seed.sql');
const POINT = /ST_GeomFromText\('POINT\(([\d.]+) ([\d.]+)\)'/g;
const LINE = /ST_GeomFromText\('LINESTRING\(([^)]*)\)'/;
const STOPS = /'(\[\{"seq".*?\}\])'/;
const DURATION = /(,\s*)(\d+)(,\s*[\d.]+,\s*'(?:electric|hybrid)')/; // est_duration_min sits before rate_per_km, vehicle_type

const round5 = n => Math.round(n * 1e5) / 1e5;
const dist2 = ([a, b], [c, d]) => (a - c) ** 2 + (b - d) ** 2;
const same = (p, q) => p[0] === q[0] && p[1] === q[1];

// The OSRM line, starting and ending at the seeded points, with every stop as a vertex (in order along the line).
function splice(coords, start, stops, end) {
  const line = coords.map(([lng, lat]) => [round5(lng), round5(lat)]);
  let from = 0;
  for (const stop of stops) {
    let best = from;
    for (let i = from; i < line.length; i += 1) if (dist2(line[i], stop) < dist2(line[best], stop)) best = i;
    if (!same(line[best], stop)) line.splice(best + 1, 0, stop);
    from = same(line[best], stop) ? best + 1 : best + 2;
  }
  if (!same(line[0], start)) line.unshift(start);
  if (!same(line[line.length - 1], end)) line.push(end);
  return line.filter((p, i) => i === 0 || !same(p, line[i - 1]));
}

async function main() {
  const write = process.argv.includes('--write');
  const osrm = createOsrm({ baseUrl: appConfig().osrmUrl, timeoutMs: 15000 });
  let sql = fs.readFileSync(SEED, 'utf8');
  const head = sql.indexOf('INSERT INTO ride ');
  const tail = sql.indexOf(';', head);
  const rows = sql.slice(head, tail).split(/\n(?=\s+-- R\d+ )/).slice(1);

  let block = sql.slice(head, tail);
  for (const row of rows) {
    const name = row.trim().split('\n')[0].replace(/^-- /, '');
    const [start, end] = [...row.matchAll(POINT)].map(m => [Number(m[1]), Number(m[2])]);
    const stopsJson = row.match(STOPS);
    const stops = stopsJson ? JSON.parse(stopsJson[1]).map(s => [s.lng, s.lat]) : [];
    const route = await osrm.route([start, ...stops, end]);
    const line = splice(route.coordinates, start, stops, end);
    const text = line.map(([lng, lat]) => `${lng} ${lat}`).join(', ');
    console.log(`${name}\n  ${line.length} points, ${route.distanceKm} km, ${route.durationMin} min`);
    const next = row.replace(LINE, `ST_GeomFromText('LINESTRING(${text})'`).replace(DURATION, (_m, sep, _old, rest) => `${sep}${route.durationMin}${rest}`);
    if (!write) console.log(`  LINESTRING(${text.length > 120 ? `${text.slice(0, 120)}...` : text})`);
    block = block.replace(row, next);
  }
  if (write) {
    sql = sql.slice(0, head) + block + sql.slice(tail);
    fs.writeFileSync(SEED, sql);
    console.log(`\nWrote ${rows.length} routes into ${SEED}`);
  }
}

main().catch((err) => { console.error(`FAIL ${err.code || ''} ${err.message}`.trim()); process.exit(1); });
