const reports = require('../../services/reportService');
const { counts } = require('../../services/countsService');
const { ok } = require('../../lib/respond');

const revenue = async (req, res) => ok(res, await reports.revenue(req.deps, req.valid.query));
const activeUsers = async (req, res) => ok(res, await reports.activeUsers(req.deps, req.valid.query));
const completedRides = async (req, res) => ok(res, await reports.completedRides(req.deps, req.valid.query));
const carbon = async (req, res) => ok(res, await reports.carbon(req.deps, req.valid.query));
const dashboardCounts = async (req, res) => ok(res, await counts(req.deps.pool, req.now));

module.exports = { revenue, activeUsers, completedRides, carbon, dashboardCounts };
