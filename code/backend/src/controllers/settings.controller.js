const settings = require('../services/settingsService');
const { ok } = require('../lib/respond');

const getPublic = async (req, res) => ok(res, await settings.publicSettings(req.deps));

module.exports = { getPublic };
