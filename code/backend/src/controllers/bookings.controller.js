const service = require('../services/bookingService');
const cancellation = require('../services/cancellationService');
const searchService = require('../services/searchService');
const { ok, created, page } = require('../lib/respond');
const { toLimitOffset, pageOf } = require('../lib/pagination');

const search = async (req, res) => ok(res, await searchService.search(req.deps, req.userId, req.valid.query, req.now));

async function request(req, res) {
  const { booking, notifications } = await service.requestBooking(req.deps, req.userId, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  return created(res, booking);
}

async function cancel(req, res) {
  const { result, notifications } = await cancellation.passengerCancel(req.deps, req.userId, req.valid.params.id, req.now);
  req.deps.notifier.dispatch(notifications);
  return ok(res, result);
}

const cancellationPreview = async (req, res) => ok(res, await cancellation.passengerPreview(req.deps, req.userId, req.valid.params.id, req.now));

const paymentMethod = async (req, res) => ok(res, await service.changePaymentMethod(req.deps, req.userId, req.valid.params.id, req.valid.body.paymentMethod));

async function mine(req, res) {
  const { page: p, pageSize, status } = req.valid.query;
  const rows = await service.listMine(req.deps, req.userId, { bucket: status, ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const get = async (req, res) => ok(res, await service.getBooking(req.deps, req.userId, req.valid.params.id));

module.exports = { search, request, cancel, cancellationPreview, paymentMethod, mine, get };
