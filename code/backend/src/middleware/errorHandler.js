// Turns every error into the API error format { error: { code, message, details } } (backend roadmap Part C4).
// Order: AppError, bad JSON, upload too large, database errors, the database layer's own error classes, then 500.
// A 500 never shows its real message or stack to the client; it is logged instead.
const { AppError, ERROR_CODES } = require('../lib/errors');
const { DbError } = require('../db/errors');

const DOMAIN_ERRORS = new Set(['BookingError', 'RideError', 'LedgerError', 'CompletionError']);
const DB_MAP = { CONFLICT: 'CONFLICT', INVALID_STATE: 'INVALID_STATE', IMMUTABLE: 'IMMUTABLE', NOT_FOUND_REF: 'NOT_FOUND' };

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err && err.type === 'entity.parse.failed') return new AppError('BAD_JSON', 'The request body is not valid JSON.');
  if (err && err.code === 'LIMIT_FILE_SIZE') return new AppError('FILE_TOO_LARGE', 'The file is larger than 5 MB.');
  if (err instanceof DbError && DB_MAP[err.code]) {
    return new AppError(DB_MAP[err.code], err.code === 'CONFLICT' ? 'This conflicts with existing data.' : 'The change is not allowed.',
      err.constraint ? { constraint: err.constraint } : undefined);
  }
  if (err && DOMAIN_ERRORS.has(err.name) && Object.prototype.hasOwnProperty.call(ERROR_CODES, err.code) && ERROR_CODES[err.code] < 500) {
    return new AppError(err.code, err.message, err.details);
  }
  return null;
}

// Express recognises an error handler by its four parameters, so `next` stays even though it is not called.
// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  const known = toAppError(err);
  const e = known || new AppError('INTERNAL_ERROR', 'Something went wrong');
  if (e.status >= 500) {
    const log = req.log || (req.deps && req.deps.logger);
    if (log) log.error({ err }, 'request failed');
  }
  const body = { code: e.code, message: e.message };
  if (e.details !== undefined) body.details = e.details;
  res.status(e.status).json({ error: body });
};
