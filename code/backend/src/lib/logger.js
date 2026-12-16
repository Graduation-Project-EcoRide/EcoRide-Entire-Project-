// The process logger (pino). Secrets are redacted wherever they could appear.
const pino = require('pino');

const REDACT = ['req.headers.authorization', '*.password', '*.newPassword', '*.currentPassword', '*.code', '*.token', '*.accessToken'];

function createLogger(level = 'info') {
  return pino({ level, redact: { paths: REDACT, censor: '[redacted]' } });
}

module.exports = { createLogger, REDACT };
