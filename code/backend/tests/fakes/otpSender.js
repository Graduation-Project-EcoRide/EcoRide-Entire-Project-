// Approved test double (F16): records OTP messages instead of sending them over WhatsApp.
function fakeOtpSender() {
  const sent = [];
  let failures = 0;
  return {
    sent,
    async send({ phone, code, purpose }) {
      if (failures > 0) { failures -= 1; throw new Error('fake OTP sender failure'); }
      sent.push({ phone, code, purpose });
    },
    lastCode(phone) {
      for (let i = sent.length - 1; i >= 0; i--) if (sent[i].phone === phone) return sent[i].code;
      return null;
    },
    failNext(times = 1) { failures = times; },
    clear() { sent.length = 0; },
  };
}

module.exports = { fakeOtpSender };
