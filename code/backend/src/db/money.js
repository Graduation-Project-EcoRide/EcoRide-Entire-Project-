// Money in JavaScript is always integer cents (1 JOD = 100). No floats.
// DECIMAL columns come back from mysql2 as strings such as '0.10'.

function assertInt(n, what = 'value') {
  if (!Number.isSafeInteger(n)) throw new TypeError(`${what} must be an integer number of cents`);
  return n;
}

// '0.10' -> 10, '-3.5' -> -350, 5 -> 500. More than 2 decimals is an error unless the extra digits are zeros ('0.100').
function toCents(value) {
  const s = String(value).trim();
  const m = s.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!m) throw new TypeError(`Not a money amount: ${JSON.stringify(s)}`);
  const [, sign, whole, frac = ''] = m;
  if (/[1-9]/.test(frac.slice(2))) throw new RangeError(`More than 2 decimals: ${s}`);
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return assertInt(sign ? -cents : cents, 'amount');
}

// 30 -> '0.30', -350 -> '-3.50'
function fromCents(cents) {
  assertInt(cents, 'cents');
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// Nearest multiple of `step` cents, halves round up (83 -> 85, 32 -> 30, 2.5 -> 5).
function roundToStep(cents, step = 5) {
  assertInt(cents, 'cents');
  assertInt(step, 'step');
  if (step <= 0) throw new RangeError('step must be positive');
  return Math.floor((cents * 2 + step) / (step * 2)) * step;
}

// Rounds the exact fraction num/den (cents, den > 0, both integers) to the nearest multiple of step, halves up. No floats.
function roundRatioToStep(num, den, step = 5) {
  assertInt(num, 'num');
  assertInt(den, 'den');
  assertInt(step, 'step');
  if (den <= 0 || step <= 0) throw new RangeError('den and step must be positive');
  return Math.floor((num * 2 + step * den) / (den * step * 2)) * step;
}

function minCents(...values) {
  if (values.length === 0) throw new TypeError('minCents needs at least one value');
  return Math.min(...values.map(v => assertInt(v)));
}

module.exports = { toCents, fromCents, roundToStep, roundRatioToStep, minCents };
