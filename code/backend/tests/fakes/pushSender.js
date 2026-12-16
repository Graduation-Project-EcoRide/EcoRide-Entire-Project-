// Approved test double (F16): records push messages instead of sending them to Firebase Cloud Messaging.
// failNext(code) makes the next send throw an error with that FCM code (e.g. 'messaging/registration-token-not-registered').
function fakePushSender() {
  const sent = [];
  const queue = [];
  let attempts = 0;
  const fail = () => {
    if (!queue.length) return;
    const err = new Error(`fake FCM error ${queue[0]}`);
    err.code = queue.shift();
    throw err;
  };
  return {
    sent,
    get attempts() { return attempts; }, // every call to send, failed or not
    async send(message) {
      attempts += 1;
      fail();
      sent.push(message);
      return `fake-${sent.length}`;
    },
    async sendMany(messages) {
      const results = [];
      for (const m of messages) {
        try { results.push({ success: true, messageId: await this.send(m) }); }
        catch (error) { results.push({ success: false, error }); }
      }
      return results;
    },
    failNext(code, times = 1) { for (let i = 0; i < times; i++) queue.push(code); },
    clear() { sent.length = 0; queue.length = 0; attempts = 0; },
  };
}

module.exports = { fakePushSender };
