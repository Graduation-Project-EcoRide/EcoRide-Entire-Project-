// Request validation with zod 4 (backend roadmap Part C3).
// validate({ body, query, params }) parses each part and puts the result on req.valid.body / .query / .params.
// Express 5 makes req.query read-only, so the parsed values never go back onto req.query.
// A failure gives 422 VALIDATION_FAILED with details [{ path, message }]. If every problem is a coordinate outside
// Jordan, the code is OUTSIDE_JORDAN instead.
const { z } = require('zod');
const { AppError } = require('./errors');
const { normalizeJordanMobile } = require('./phone');
const { toCents } = require('../db/money');

// Jordan's bounding box (F44).
const JORDAN = Object.freeze({ minLng: 34.88, maxLng: 39.31, minLat: 29.18, maxLat: 33.38 });

function toDetails(issues) {
  return issues.map(i => ({
    path: i.code === 'unrecognized_keys' ? [...i.path, ...i.keys].join('.') : i.path.join('.'),
    message: i.message,
  }));
}

function failure(error) {
  const issues = error.issues;
  if (issues.length && issues.every(i => i.params && i.params.code === 'OUTSIDE_JORDAN')) {
    return new AppError('OUTSIDE_JORDAN', 'The location must be inside Jordan.', toDetails(issues));
  }
  return new AppError('VALIDATION_FAILED', 'Some fields are missing or invalid.', toDetails(issues));
}

// Express middleware.
function validate(schemas = {}) {
  return (req, res, next) => {
    req.valid = req.valid || {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const input = part === 'body' ? (req.body === undefined ? {} : req.body) : req[part];
      const result = schemas[part].safeParse(input);
      if (!result.success) return next(failure(result.error));
      req.valid[part] = result.data;
    }
    return next();
  };
}

// Parses a value outside a request (services, sockets). Throws the same AppError.
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw failure(result.error);
  return result.data;
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared field rules
// ---------------------------------------------------------------------------------------------------------------------

const phone = z.string().transform((v, ctx) => {
  const n = normalizeJordanMobile(v);
  if (!n) { ctx.addIssue({ code: 'custom', message: 'Enter a Jordanian mobile number' }); return z.NEVER; }
  return n;
});

const password = z.string()
  .min(8, 'The password needs at least 8 characters')
  .max(64, 'The password can have at most 64 characters')
  .regex(/[A-Za-z]/, 'The password needs at least one letter')
  .regex(/\d/, 'The password needs at least one digit');

// A JOD amount as a string ("12.50"), returned as integer cents, between min and max (strings, inclusive).
function money(min, max) {
  const lo = toCents(min), hi = toCents(max);
  return z.string().regex(/^\d{1,4}(\.\d{1,2})?$/, 'Enter an amount like 12.50').transform((v, ctx) => {
    const cents = toCents(v);
    if (cents < lo || cents > hi) { ctx.addIssue({ code: 'custom', message: `The amount must be between ${min} and ${max}` }); return z.NEVER; }
    return cents;
  });
}

const inJordan = { message: 'The location must be inside Jordan', params: { code: 'OUTSIDE_JORDAN' } };
const lng = z.number().finite().refine(v => v >= JORDAN.minLng && v <= JORDAN.maxLng, inJordan);
const lat = z.number().finite().refine(v => v >= JORDAN.minLat && v <= JORDAN.maxLat, inJordan);
const point = z.object({ lng, lat }).strict();
const place = z.object({ address: z.string().trim().min(1).max(255), lng, lat }).strict();

const isoDateTime = z.iso.datetime({ offset: true, message: 'Use an ISO 8601 date and time with an offset or Z' }).transform(v => new Date(v));
const date = z.iso.date({ message: 'Use the format YYYY-MM-DD' });
const id = z.coerce.number().int().min(1).max(2147483647);
const reason = z.string().trim().min(1, 'A reason is required').max(500);

module.exports = { validate, parse, z, phone, password, money, lng, lat, point, place, isoDateTime, date, id, reason, JORDAN };
