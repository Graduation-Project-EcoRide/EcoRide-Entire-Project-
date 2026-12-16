const service = require('../services/walletService');
const { ok, created, page } = require('../lib/respond');
const { toLimitOffset, pageOf } = require('../lib/pagination');

const getWallet = async (req, res) => ok(res, await service.summary(req.deps, req.userId));

async function getTransactions(req, res) {
  const { page: p, pageSize } = req.valid.query;
  const rows = await service.transactions(req.deps, req.userId, toLimitOffset({ page: p, pageSize }));
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

async function postTopup(req, res) {
  const { transaction, notifications } = await service.requestTopup(req.deps, req.userId, req.valid.body, req.uploads.proof, req.now);
  req.deps.notifier.dispatch(notifications);
  return created(res, transaction);
}

async function postWithdrawal(req, res) {
  const { transaction, notifications } = await service.requestWithdrawal(req.deps, req.userId, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return created(res, transaction);
}

module.exports = { getWallet, getTransactions, postTopup, postWithdrawal };
