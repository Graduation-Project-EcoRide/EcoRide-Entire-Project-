const service = require('../services/geoService');
const { ok } = require('../lib/respond');

const search = async (req, res) => ok(res, await service.search(req.deps, req.valid.query));
const reverse = async (req, res) => ok(res, await service.reverse(req.deps, req.valid.query));
const route = async (req, res) => ok(res, await service.route(req.deps, req.valid.body));

// One map tile, as PNG. Phones and proxies may keep it for a day.
const tile = async (req, res) => {
  const { z, x, y } = req.valid.params;
  const png = await req.deps.tiles.get(z, x, y);
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(png);
};

module.exports = { search, reverse, route, tile };
