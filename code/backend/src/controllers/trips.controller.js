const service = require('../services/tripService');
const { ok } = require('../lib/respond');

// Runs a driver action that returns { result, notifications }: the people concerned are told after the commit.
const act = run => async (req, res) => {
  const { result, notifications } = await run(req);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
};

const start = async (req, res) => {
  const { ride, notifications } = await service.startRide(req.deps, req.userId, req.valid.params.id, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, ride);
};

const location = async (req, res) => ok(res, await service.getLocation(req.deps, req.userId, req.valid.params.id));

const arrived = act(req => service.markArrived(req.deps, req.userId, req.valid.params.id, req.valid.body, req.now));
const onBoard = act(req => service.markOnBoard(req.deps, req.userId, req.valid.params.id));
const noShow = act(req => service.markNoShow(req.deps, req.userId, req.valid.params.id, req.now));
const dropOff = act(req => service.dropOff(req.deps, req.userId, req.valid.params.id, req.now));
const end = act(req => service.endRide(req.deps, req.userId, req.valid.params.id, req.now));

module.exports = { start, location, arrived, onBoard, noShow, dropOff, end };
