const service = require('../../services/supportAdminService');
const { ok, created, page } = require('../../lib/respond');
const { toLimitOffset, pageOf } = require('../../lib/pagination');

async function queue(req, res) {
  const { page: p, pageSize, ...filters } = req.valid.query;
  const rows = await service.queue(req.deps, { ...filters, ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const getTicket = async (req, res) => ok(res, await service.getTicket(req.deps, req.valid.params.id));

// Runs a decision that returns { result, notifications }, tells the people concerned after the commit, and answers with the result.
const decide = (run, respond = ok) => async (req, res) => {
  const { result, notifications } = await run(req);
  req.deps.notifier.dispatch(notifications);
  req.deps.notifier.countsChanged(); // a ticket was decided, merged or put on hold
  return respond(res, result);
};

const setStatus = decide(req => service.setStatus(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now));
const merge = decide(req => service.merge(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now));
const resolve = decide(req => service.resolve(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now));
const cashDecision = decide(req => service.decideCash(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now));
const reverseNoShow = decide(req => service.reverseNoShow(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now), created);
const reverseCompensation = decide(req => service.reverseCompensation(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now), created);
const refundFare = decide(req => service.refundFare(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now), created);

// Streams the evidence file; a read error after the headers went out can only end the response.
async function evidence(req, res, next) {
  const f = await service.openEvidence(req.deps, req.valid.params.id);
  res.set({ 'Content-Type': f.contentType, 'Content-Length': String(f.size), 'Cache-Control': 'private, no-store' });
  f.stream.on('error', err => (res.headersSent ? res.destroy(err) : next(err)));
  f.stream.pipe(res);
}

module.exports = { queue, getTicket, evidence, setStatus, merge, resolve, cashDecision, reverseNoShow, reverseCompensation, refundFare };
