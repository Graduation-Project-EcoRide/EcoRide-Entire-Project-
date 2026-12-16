// All scheduled jobs and how often each runs. jobs/scheduler.js registers them with node-cron (minute, hour, day, night) and sends what they return.
// Every job is `async (pool, now)`, transactional, and safe to run again with the same `now` (it then reports affected = 0).
const { expireRequests, expireRides } = require('./requests');
const { autoEndRides, rideReminders } = require('./rides');
const { defaultUnpaid, autoPaidCash } = require('./payments');
const { reverificationSweep, flagLateCancellers, purgeChat, purgeOtp } = require('./housekeeping');

const JOBS = [
  { name: 'expireRequests', run: expireRequests, every: 'minute' },
  { name: 'expireRides', run: expireRides, every: 'minute' },
  { name: 'autoEndRides', run: autoEndRides, every: 'minute' },
  { name: 'rideReminders', run: rideReminders, every: 'minute', readOnly: true },
  { name: 'defaultUnpaid', run: defaultUnpaid, every: 'hour' },
  { name: 'autoPaidCash', run: autoPaidCash, every: 'hour' },
  { name: 'flagLateCancellers', run: flagLateCancellers, every: 'hour' },
  { name: 'reverificationSweep', run: reverificationSweep, every: 'day' },
  { name: 'purgeChat', run: purgeChat, every: 'day' },
  { name: 'purgeOtp', run: purgeOtp, every: 'night' },
];

module.exports = { JOBS, expireRequests, expireRides, autoEndRides, rideReminders, defaultUnpaid, autoPaidCash, reverificationSweep, flagLateCancellers, purgeChat, purgeOtp };
