const service = require('../services/paymentService');
const { ok, created, page } = require('../lib/respond');
const { toLimitOffset, pageOf } = require('../lib/pagination');

// Runs an action that returns { result, notifications }: the people concerned are told after the commit.
const act = run => async (req, res) => {
  const { result, notifications } = await run(req);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
};

const pay = act(req => service.payNow(req.deps, req.userId, req.valid.params.id, req.now));
const confirmCash = act(req => service.confirmCash(req.deps, req.userId, req.valid.params.id, req.now));
const reportUnpaid = act(req => service.reportUnpaid(req.deps, req.userId, req.valid.params.id, req.now));

const rate = async (req, res) => created(res, await service.rate(req.deps, req.userId, req.valid.params.id, req.valid.body));

async function pending(req, res) {
  const { page: p, pageSize } = req.valid.query;
  const rows = await service.pending(req.deps, req.userId, toLimitOffset({ page: p, pageSize }));
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

module.exports = { pay, confirmCash, reportUnpaid, rate, pending };
