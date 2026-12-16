// The error type services and middleware throw. The HTTP status comes from errorCodes.js, so an unknown code is a bug.
const ERROR_CODES = require('./errorCodes');

class AppError extends Error {
  constructor(code, message, details) {
    if (!Object.prototype.hasOwnProperty.call(ERROR_CODES, code)) throw new TypeError(`Unknown error code: ${code}`);
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_CODES[code];
    if (details !== undefined) this.details = details;
  }
}

module.exports = { AppError, ERROR_CODES };
