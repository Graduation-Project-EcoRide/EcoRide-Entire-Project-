const service = require('../services/supportService');
const { ok, created, page } = require('../lib/respond');
const { toLimitOffset, pageOf } = require('../lib/pagination');

async function createTicket(req, res) {
  const { ticket, notifications } = await service.createTicket(req.deps, req.userId, req.valid.body, req.uploads && req.uploads.evidence, req.now);
  req.deps.notifier.dispatch(notifications);
  return created(res, ticket);
}

async function mine(req, res) {
  const { page: p, pageSize } = req.valid.query;
  const rows = await service.listMine(req.deps, req.userId, toLimitOffset({ page: p, pageSize }));
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const getTicket = async (req, res) => ok(res, await service.getTicket(req.deps, req.userId, req.valid.params.id));

module.exports = { createTicket, mine, getTicket };
