const { route } = require('./registry');
const { validate, z, lng, lat, point } = require('../lib/validate');
const { requireUser } = require('../middleware/auth');
const c = require('../controllers/geo.controller');

const lang = z.enum(['ar', 'en']).default('ar');
const schemas = {
  search: z.object({ q: z.string().trim().min(2).max(200), lang }).strict(),
  // query strings are text: coerce to numbers first, then apply the Jordan rule
  reverse: z.object({ lng: z.coerce.number().pipe(lng), lat: z.coerce.number().pipe(lat), lang }).strict(),
  route: z.object({ points: z.array(point).min(2).max(7) }).strict(),
  // a tile of the standard web map grid: zoom 0 to 19, x and y from 0 to 2^z - 1
  tile: z.object({ z: z.coerce.number().int().min(0).max(19), x: z.coerce.number().int().min(0), y: z.coerce.number().int().min(0) }).strict()
    .refine(t => t.x < 2 ** t.z && t.y < 2 ** t.z, { message: 'The tile is outside the grid of its zoom' }),
};

function register(router, deps) {
  route(router, 'get', '/geo/search', requireUser, validate({ query: schemas.search }), c.search);
  route(router, 'get', '/geo/reverse', requireUser, validate({ query: schemas.reverse }), c.reverse);
  route(router, 'post', '/geo/route', requireUser, validate({ body: schemas.route }), c.route);
  // Public: the map component of the app loads tiles without the login token (F53). Rate-limited per IP.
  route(router, 'get', '/geo/tiles/:z/:x/:y.png', deps.limiters.tiles, validate({ params: schemas.tile }), c.tile);
}

module.exports = { register };
