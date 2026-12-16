// When a cancellation is free (FR10, FR18, UC-04, UC-24). Pure functions of times; every bound is inclusive (the last second still counts as free).
// Times are Date objects (or anything `new Date()` accepts).
const { FREE_CANCEL_AFTER_ACCEPT_MIN, FREE_CANCEL_MIN_BEFORE_DEP_MIN, FREE_CANCEL_EARLY_HOURS, DRIVER_FREE_REMOVE_MIN, DRIVER_FREE_CANCEL_HOURS } = require('../config/rules');

const MIN = 60 * 1000, HOUR = 60 * MIN;
const t = d => new Date(d).getTime();

// A passenger cancelling an ACCEPTED booking is free (a) within 15 minutes of the acceptance, as long as the ride is still at least 60 minutes
// away, or (b) at least 9 hours before departure.
const withinGracePeriod = (acceptedAt, departureAt, now) =>
  t(now) <= t(acceptedAt) + FREE_CANCEL_AFTER_ACCEPT_MIN * MIN && t(now) <= t(departureAt) - FREE_CANCEL_MIN_BEFORE_DEP_MIN * MIN;
const nineHoursBefore = (departureAt, now) => t(now) <= t(departureAt) - FREE_CANCEL_EARLY_HOURS * HOUR;
const passengerCancelIsFree = (acceptedAt, departureAt, now) => withinGracePeriod(acceptedAt, departureAt, now) || nineHoursBefore(departureAt, now);

// Which rule makes it free, for the preview: 'within_15_min', 'nine_hours_before' or 'late' (not free).
function passengerCancelRule(acceptedAt, departureAt, now) {
  if (withinGracePeriod(acceptedAt, departureAt, now)) return 'within_15_min';
  if (nineHoursBefore(departureAt, now)) return 'nine_hours_before';
  return 'late';
}

// A driver removing an accepted passenger is free within 10 minutes of the acceptance.
const driverRemoveIsFree = (acceptedAt, now) => t(now) <= t(acceptedAt) + DRIVER_FREE_REMOVE_MIN * MIN;

// A driver cancelling the whole ride is free at least 12 hours before departure.
const driverCancelIsFree = (departureAt, now) => t(now) <= t(departureAt) - DRIVER_FREE_CANCEL_HOURS * HOUR;

module.exports = { passengerCancelIsFree, passengerCancelRule, driverRemoveIsFree, driverCancelIsFree };
