// The only clock for business time (backend roadmap Part C6). Tests pass a fake clock instead.
//
// Business time is always WHOLE SECONDS. MySQL DATETIME has no fractions and ROUNDS what it is given, so a stored time could land up to
// half a second in the future of the moment it was written (a used OTP code would still look valid for a moment). Cutting every
// "now" to whole seconds keeps stored values and comparisons consistent.
const wholeSeconds = date => new Date(Math.floor(date.getTime() / 1000) * 1000);

const realClock = Object.freeze({ now: () => wholeSeconds(new Date()) });

module.exports = { realClock, wholeSeconds };
