// The 8 admin-editable settings (FR21, FR05, FR03, FR13, FR07). Rides already created keep their own copy of the rate (FR21);
// new rides, fares and reports use the new values. Every change is audited in the same transaction.
const { AppError } = require('../lib/errors');
const { fromCents, toCents } = require('../db/money');
const { withTransaction } = require('../db/tx');
const settingRepo = require('../db/settingRepo');
const auditRepo = require('../db/auditRepo');
const { DEPOSIT_JOD } = require('../config/rules');

// pattern: what the stored text looks like. positive: must be above 0 (otherwise 0 or more is fine).
const RATE_OR_FACTOR = { pattern: /^\d{1,3}(\.\d{1,3})?$/, positive: true, hint: 'a number above 0 with up to 3 decimals, like 0.045' };
const RULES = {
  rate_per_km_electric: RATE_OR_FACTOR,
  rate_per_km_hybrid: RATE_OR_FACTOR,
  ef_petrol: RATE_OR_FACTOR,
  ef_hybrid: RATE_OR_FACTOR,
  ef_electric: RATE_OR_FACTOR,
  commission_per_ride: { pattern: /^\d{1,3}(\.\d{1,2})?$/, positive: false, hint: 'an amount of 0 or more with up to 2 decimals, like 0.10' },
  driver_min_balance: { pattern: /^\d{1,4}(\.\d{1,2})?$/, positive: false, hint: 'an amount of 0 or more with up to 2 decimals, like 5.00' },
  match_radius_km: { pattern: /^\d{1,2}(\.\d{1,3})?$/, positive: true, hint: 'a distance in km above 0 with up to 3 decimals, like 1.5' },
};
const KEYS = Object.keys(RULES);

const getAll = deps => settingRepo.getAll(deps.pool);

// Returns { key, value, previous }. `value` was already turned into text by the route (numbers become their text form).
async function update(deps, adminId, key, value, reason, now) {
  const rule = RULES[key];
  if (!rule) throw new AppError('UNKNOWN_SETTING', `There is no setting named ${key}.`);
  if (!rule.pattern.test(value) || (rule.positive && Number(value) <= 0)) {
    throw new AppError('VALIDATION_FAILED', 'Some fields are missing or invalid.', [{ path: 'value', message: `${key} must be ${rule.hint}` }]);
  }
  return withTransaction(deps.pool, async conn => {
    const previous = await settingRepo.update(conn, key, value);
    await auditRepo.record(conn, { adminId, action: 'update_setting', targetType: 'setting', targetId: null, reason: `${key}: ${previous} -> ${value}. ${reason}`.slice(0, 500), now });
    return { key, value, previous };
  });
}

// What the apps may read (F34): the deposit, the driver minimum balance, the match radius, the rates and the commission.
async function publicSettings(deps) {
  const s = await settingRepo.getAll(deps.pool);
  const rate = v => Number(v).toFixed(3);
  const amount = v => fromCents(toCents(Number(v).toFixed(2)));
  return {
    depositJod: DEPOSIT_JOD,
    driverMinBalance: amount(s.driver_min_balance),
    matchRadiusKm: Number(s.match_radius_km),
    ratesPerKm: { electric: rate(s.rate_per_km_electric), hybrid: rate(s.rate_per_km_hybrid) },
    commissionPerRide: amount(s.commission_per_ride),
  };
}

module.exports = { getAll, update, publicSettings, KEYS, RULES };
