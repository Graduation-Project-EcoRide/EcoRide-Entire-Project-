const service = require('../../services/financeService');
const { ok, created, page } = require('../../lib/respond');
const { toLimitOffset, pageOf } = require('../../lib/pagination');

const topups = async (req, res) => ok(res, await service.topupQueue(req.deps, req.now));
const withdrawals = async (req, res) => ok(res, await service.withdrawalQueue(req.deps, req.now));

// Runs a decision that returns { result, notifications }, tells the people concerned after the commit, and answers with the result.
const decide = (run) => async (req, res) => {
  const { result, notifications } = await run(req);
  req.deps.notifier.dispatch(notifications);
  req.deps.notifier.countsChanged(); // a queue shrank
  return ok(res, result);
};

const approveTopup = decide(req => service.approveTopup(req.deps, req.admin.id, req.valid.params.id, req.now));
const rejectTopup = decide(req => service.rejectTopup(req.deps, req.admin.id, req.valid.params.id, req.valid.body, req.now));
const completeWithdrawal = decide(req => service.completeWithdrawal(req.deps, req.admin.id, req.valid.params.id, req.now));
const rejectWithdrawal = decide(req => service.rejectWithdrawal(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));
const transferFailed = decide(req => service.withdrawalTransferFailed(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));

async function transactions(req, res) {
  const { page: p, pageSize, ...filters } = req.valid.query;
  const rows = await service.searchTransactions(req.deps, { ...filters, ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const reverse = async (req, res) => created(res, await service.reverse(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now));
const payout = async (req, res) => created(res, await service.payoutBannedUser(req.deps, req.admin.id, req.valid.params.userId, req.valid.body, req.now));

// Streams the proof; a read error after the headers went out can only end the response.
async function proof(req, res, next) {
  const f = await service.openProof(req.deps, req.valid.params.id);
  res.set({ 'Content-Type': f.contentType, 'Content-Length': String(f.size), 'Cache-Control': 'private, no-store' });
  f.stream.on('error', err => (res.headersSent ? res.destroy(err) : next(err)));
  f.stream.pipe(res);
}

module.exports = { topups, withdrawals, approveTopup, rejectTopup, completeWithdrawal, rejectWithdrawal, transferFailed, transactions, reverse, payout, proof };
