const service = require('../../services/moderationService');
const { ok, page } = require('../../lib/respond');
const { toLimitOffset, pageOf } = require('../../lib/pagination');

async function users(req, res) {
  const { page: p, pageSize, ...filters } = req.valid.query;
  const rows = await service.listUsers(req.deps, { ...filters, ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const getUser = async (req, res) => ok(res, await service.getUser(req.deps, req.valid.params.id));
const getRide = async (req, res) => ok(res, await service.getRide(req.deps, req.valid.params.id));

// Runs a change that returns { result, notifications }, tells the people concerned after the commit, and answers with the result.
const decide = run => async (req, res) => {
  const { result, notifications } = await run(req);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
};

const suspend = decide(req => service.suspend(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));
const ban = decide(req => service.ban(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));
const reinstate = decide(req => service.reinstate(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));
const forceCancel = decide(req => service.forceCancelRide(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));

module.exports = { users, getUser, getRide, suspend, ban, reinstate, forceCancel };
