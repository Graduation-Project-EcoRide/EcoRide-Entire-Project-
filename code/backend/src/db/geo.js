// Geography helpers. All geometry is SRID 4326 and JavaScript always works in [lng, lat]
// (the order OSRM, GeoJSON and Turf use). SQL reads and writes with 'axis-order=long-lat'.

const METRES_PER_DEGREE_LAT = 111320;

// Write: ST_GeomFromText(?, 4326, 'axis-order=long-lat')   (bind pointWkt(..) or lineWkt(..) to the ?)
const GEO_IN = "ST_GeomFromText(?, 4326, 'axis-order=long-lat')";

const IDENT = /^[A-Za-z_][A-Za-z0-9_.]*$/;
function ident(name) {
  if (!IDENT.test(name)) throw new Error(`Not a SQL identifier: ${name}`);
  return name;
}

// Read a POINT column as two columns: `${alias}_lng`, `${alias}_lat`
function pointOut(col, alias = col.split('.').pop()) {
  return `ST_Longitude(${ident(col)}) AS ${ident(alias)}_lng, ST_Latitude(${col}) AS ${alias}_lat`;
}

// Read a LINESTRING column as WKT in lng/lat order; turn it into coordinates with parseLineWkt
function routeOut(col, alias = col.split('.').pop()) {
  return `ST_AsText(${ident(col)}, 'axis-order=long-lat') AS ${ident(alias)}`;
}

function assertCoord(c) {
  if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isFinite)) throw new TypeError('A coordinate must be [lng, lat]');
  const [lng, lat] = c;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) throw new RangeError(`Coordinate out of range: [${lng}, ${lat}]`);
  return c;
}

const pair = ([lng, lat]) => `${lng} ${lat}`;

function pointWkt(coord) {
  return `POINT(${pair(assertCoord(coord))})`;
}

function lineWkt(coords) {
  if (!Array.isArray(coords) || coords.length < 2) throw new TypeError('A route needs at least 2 coordinates');
  return `LINESTRING(${coords.map(c => pair(assertCoord(c))).join(', ')})`;
}

// 'LINESTRING(35.9 31.9,36 32)' -> [[35.9, 31.9], [36, 32]]
function parseLineWkt(wkt) {
  const m = String(wkt).match(/^LINESTRING\s*\((.*)\)$/i);
  if (!m) throw new TypeError('Not a LINESTRING');
  return m[1].split(',').map(p => {
    const [lng, lat] = p.trim().split(/\s+/).map(Number);
    return assertCoord([lng, lat]);
  });
}

// A rectangle (closed polygon WKT, lng/lat order) around a point, `radiusM` metres from the centre to each side.
function boxAround(coord, radiusM) {
  const [lng, lat] = assertCoord(coord);
  if (!(radiusM > 0)) throw new RangeError('radiusM must be positive');
  const dLat = radiusM / METRES_PER_DEGREE_LAT;
  const dLng = radiusM / (METRES_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180));
  const w = lng - dLng, e = lng + dLng, s = lat - dLat, n = lat + dLat;
  return `POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))`;
}

module.exports = { GEO_IN, pointOut, routeOut, pointWkt, lineWkt, parseLineWkt, boxAround, METRES_PER_DEGREE_LAT };
