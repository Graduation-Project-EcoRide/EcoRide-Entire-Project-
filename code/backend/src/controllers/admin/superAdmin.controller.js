const admins = require('../../services/adminManagementService');
const settings = require('../../services/settingsService');
const EVENTS = require('../../sockets/events');
const broadcasts = require('../../services/broadcastService');
const { ok, created, accepted, page } = require('../../lib/respond');
const { toLimitOffset, pageOf } = require('../../lib/pagination');

// Runs a paged query that returns up to pageSize + 1 rows and answers with { data, meta }.
async function paged(res, query, run) {
  const { page: p, pageSize } = query;
  const rows = await run({ ...toLimitOffset({ page: p, pageSize }) });
  const { items, meta } = pageOf(rows, p, pageSize);
  return page(res, items, meta);
}

const listAdmins = (req, res) => paged(res, req.valid.query, lo => admins.list(req.deps, lo));
const createAdmin = async (req, res) => created(res, await admins.create(req.deps, req.admin.id, req.valid.body, req.now));

async function deactivateAdmin(req, res) {
  const admin = await admins.deactivate(req.deps, req.admin.id, req.valid.params.id, req.valid.body.reason, req.now);
  req.deps.notifier.dispatch([{ to: 'disconnect', adminId: admin.id }]); // their token is dead, close their sockets too
  return ok(res, admin);
}

const getSettings = async (req, res) => ok(res, await settings.getAll(req.deps));
// F58: after the change is committed, every connected app is told which setting changed so it reloads GET /settings/public (the apps never wait for the next sign-in).
async function updateSetting(req, res) {
  const done = await settings.update(req.deps, req.admin.id, req.valid.params.key, req.valid.body.value, req.valid.body.reason, req.now);
  req.deps.notifier.dispatch([{ to: 'room', room: 'users:all', event: EVENTS.SETTINGS_UPDATED, payload: { key: done.key } }]);
  return ok(res, done);
}

function listAudit(req, res) {
  const { page: _p, pageSize: _s, ...filters } = req.valid.query;
  return paged(res, req.valid.query, lo => admins.listAudit(req.deps, { ...filters, ...lo }));
}

const sendBroadcast = async (req, res) => accepted(res, await broadcasts.send(req.deps, req.admin.id, req.valid.body, req.now));

module.exports = { listAdmins, createAdmin, deactivateAdmin, getSettings, updateSetting, listAudit, sendBroadcast };
