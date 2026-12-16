// The scheduler (X4 1.4.2, F41): runs the jobs of jobs/index.js on their schedule, sends what they return, and never lets a job crash the server.
//   minute  every minute                      hour   5 minutes past every hour
//   day     03:30 Jordan time                 night  02:30 Jordan time (the OTP purge)
// 03:30 in Jordan is 00:30 UTC (UTC+3, no daylight saving), so on the day job the UTC date is the Jordan date (F41): "today" means the same thing to the
// job and to the people it concerns. A job that is still running when its next run is due is skipped, never run twice at once.
const cron = require('node-cron');
const { JOBS } = require('./index');
const { toNotifications } = require('./notifications');

const TIMEZONE = 'Asia/Amman';
const startOfMinute = d => new Date(Math.floor(d.getTime() / 60000) * 60000);
const SCHEDULES = Object.freeze({ minute: '* * * * *', hour: '5 * * * *', day: '30 3 * * *', night: '30 2 * * *' });

// deps: { pool, clock, notifier, tracker, logger }.
function createScheduler({ pool, clock, notifier, tracker, logger }) {
  const log = logger || { info() {}, warn() {}, error() {} };
  const running = new Set();
  let tasks = [];

  // Runs one job now. Returns the job's result, { skipped: true } when it is still running, or { failed: true, error } when it threw.
  async function runJob(name) {
    const job = JOBS.find(j => j.name === name);
    if (!job) throw new RangeError(`Unknown job: ${name}`);
    if (running.has(name)) { log.warn({ job: name }, 'skipped: still running'); return { skipped: true }; }
    running.add(name);
    const started = Date.now();
    let result;
    try {
      // rideReminders covers [now, now + 1 minute). node-cron fires at second 0 but may be late by a second or more on a busy process; starting the window at
      // the minute keeps the windows of consecutive runs touching, so a ride departing in that second still gets its reminder.
      const now = name === 'rideReminders' ? startOfMinute(clock.now()) : clock.now();
      result = await job.run(pool, now);
    } catch (err) {
      log.error({ job: name, err: err.message }, 'job failed');
      running.delete(name);
      return { failed: true, error: err.message };
    }
    try {
      // the job has committed: from here on a problem is about telling people, and the job's result is still returned
      if (name === 'autoEndRides') for (const r of result.rides) tracker.end(r.rideId); // the live state of an ended ride is not needed any more
      const items = await toNotifications(name, result, pool);
      if (items.length) Promise.resolve(notifier.dispatch(items)).catch(err => log.error({ job: name, err: err.message }, 'notifications failed')); // a failed send never fails a job
      if (!job.readOnly && result.affected > 0) notifier.countsChanged(); // a queue may have changed (tickets, verification, payments)
      if (result.failed && result.failed.length) log.warn({ job: name, failed: result.failed }, 'some items failed');
    } catch (err) {
      log.error({ job: name, err: err.message }, 'notifications failed');
    } finally {
      running.delete(name);
    }
    log.info({ job: name, affected: result.affected, ms: Date.now() - started }, 'job finished');
    return result;
  }

  return {
    runJob,
    // Registers every job with node-cron. The callback never throws: runJob catches everything.
    start() {
      if (tasks.length) return;
      tasks = JOBS.map(job => cron.schedule(SCHEDULES[job.every], () => { runJob(job.name); }, { timezone: TIMEZONE, name: job.name }));
      log.info({ jobs: JOBS.length }, 'scheduler started');
    },
    stop() {
      for (const t of tasks) { t.stop(); t.destroy(); }
      tasks = [];
    },
    get running() { return [...running]; },
  };
}

module.exports = { createScheduler, SCHEDULES, TIMEZONE };
