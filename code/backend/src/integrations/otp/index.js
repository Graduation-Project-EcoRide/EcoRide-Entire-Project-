// Picks the OTP sender from OTP_TRANSPORT. The WhatsApp sender is added in backend phase B27.
const { createConsoleSender } = require('./console');

function createOtpSender(config, logger) {
  if (config.otpTransport === 'console') return createConsoleSender(logger);
  throw new Error(`OTP transport "${config.otpTransport}" is not available yet`);
}

module.exports = { createOtpSender };
