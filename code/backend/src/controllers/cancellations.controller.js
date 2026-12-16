const service = require('../services/cancellationService');
const { ok } = require('../lib/respond');

async function remove(req, res) {
  const { result, notifications } = await service.driverRemovePassenger(req.deps, req.userId, req.valid.params.id, req.valid.body.reasonCode, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
}

async function cancelRide(req, res) {
  const { result, notifications } = await service.driverCancelRide(req.deps, req.userId, req.valid.params.id, req.valid.body.reasonCode, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
}

const ridePreview = async (req, res) => ok(res, await service.ridePreview(req.deps, req.userId, req.valid.params.id, req.now));

module.exports = { remove, cancelRide, ridePreview };
