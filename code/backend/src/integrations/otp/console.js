// Development OTP sender (F16): prints the code in the server log instead of sending it over WhatsApp.
// Allowed only when NODE_ENV is not production (config/app.js refuses it there). The code is part of the message text,
// which the logger's field redaction does not touch.
function createConsoleSender(logger) {
  return {
    async send({ phone, code, purpose }) {
      logger.warn(`[OTP] ${phone} ${purpose} ${code}`);
    },
  };
}

module.exports = { createConsoleSender };
