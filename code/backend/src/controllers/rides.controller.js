const service = require('../services/rideService');
const { ok, created, page } = require('../lib/respond');
const { toLimitOffset, pageOf } = require('../lib/pagination');

const create = async (req, res) => created(res, await service.createRide(req.deps, req.userId, req.valid.body, req.now));

async function mine(req, res) {
  const { page: p, pageSize, status } = req.valid.query;
  const rows = await service.listMine(req.deps, req.userId, { status, ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const get = async (req, res) => ok(res, await service.getRide(req.deps, req.userId, req.valid.params.id));

async function edit(req, res) {
  const { ride, notifications } = await service.editRide(req.deps, req.userId, req.valid.params.id, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, ride);
}

module.exports = { create, mine, get, edit };
