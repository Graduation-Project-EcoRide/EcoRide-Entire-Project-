const service = require('../services/driverOnboardingService');
const { ok, created } = require('../lib/respond');

const getProfile = async (req, res) => ok(res, await service.profileView(req.deps.pool, req.userId));

// Each onboarding action answers with the new profile view, then tells the Verification admins (after the commit, without waiting).
function onboarding(action) {
  return async (req, res) => {
    const { profile, notifications } = await service[action](req.deps, req.userId, req.valid.body, req.uploads, req.now);
    req.deps.notifier.dispatch(notifications);
    return created(res, profile);
  };
}

module.exports = { getProfile, apply: onboarding('apply'), renew: onboarding('renew'), changeVehicle: onboarding('changeVehicle') };
