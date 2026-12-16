const service = require('../../services/verificationService');
const { ok, page } = require('../../lib/respond');
const { toLimitOffset, pageOf } = require('../../lib/pagination');

async function list(req, res) {
  const { page: p, pageSize } = req.valid.query;
  const items = await service.listItems(req.deps, toLimitOffset({ page: p, pageSize }));
  const { items: shown, meta } = pageOf(items, p, pageSize);
  return page(res, shown, meta);
}

const get = async (req, res) => ok(res, await service.getItem(req.deps, req.valid.params.driverId));

async function decide(action, req, res) {
  const { result, notifications } = await service[action](req.deps, req.admin.id, req.valid.params.driverId, req.valid.body, req.now);
  req.deps.notifier.dispatch(notifications);
  req.deps.notifier.countsChanged(); // the verification queue shrank
  return ok(res, result);
}
const approve = (req, res) => decide('approve', req, res);
const reject = (req, res) => decide('reject', req, res);

// Streams the file; a read error after the headers went out can only end the response.
async function file(req, res, next) {
  const f = await service.openDocument(req.deps, req.valid.params.id);
  res.set({ 'Content-Type': f.contentType, 'Content-Length': String(f.size), 'Cache-Control': 'private, no-store' });
  f.stream.on('error', err => (res.headersSent ? res.destroy(err) : next(err)));
  f.stream.pipe(res);
}

module.exports = { list, get, approve, reject, file };
