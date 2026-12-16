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

// 201 for a new SOS ticket; 200 with the existing one when the button was pressed again within 120 seconds (F32).
async function sos(req, res) {
  const { ticketId, created: isNew, notifications } = await service.triggerSos(req.deps, req.userId, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return (isNew ? created : ok)(res, { ticketId });
}

module.exports = { createTicket, mine, getTicket, sos };
