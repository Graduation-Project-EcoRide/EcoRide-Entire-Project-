const service = require('../services/requestService');
const { ok } = require('../lib/respond');

const listRequests = async (req, res) => ok(res, await service.listRequests(req.deps, req.userId, req.valid.params.id));
const listBookings = async (req, res) => ok(res, await service.listBookings(req.deps, req.userId, req.valid.params.id, req.valid.query));

async function accept(req, res) {
  const { result, notifications } = await service.accept(req.deps, req.userId, req.valid.params.id, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
}

async function reject(req, res) {
  const { result, notifications } = await service.reject(req.deps, req.userId, req.valid.params.id, req.valid.body.reasonCode, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
}

module.exports = { listRequests, listBookings, accept, reject };
