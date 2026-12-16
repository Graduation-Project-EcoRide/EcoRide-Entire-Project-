// Firebase Cloud Messaging sender (UC-11, NFR02). firebase-admin 14 only has the modular API (F42):
// require('firebase-admin').credential does not exist, so the pieces come from 'firebase-admin/app' and 'firebase-admin/messaging'.
// The app must register its NATIVE FCM device token (getDevicePushTokenAsync), not an Expo push token.
const fs = require('fs');
const { initializeApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');

const BATCH = 500; // sendEach accepts at most 500 messages

function createFcmSender({ serviceAccountPath }) {
  if (!serviceAccountPath || !fs.existsSync(serviceAccountPath)) {
    throw new Error('The Firebase service account file was not found. Set FIREBASE_SERVICE_ACCOUNT_PATH in .env.');
  }
  const account = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));
  const app = initializeApp({ credential: cert(account) }, `ecoride-${process.pid}-${Date.now()}`);
  const messaging = getMessaging(app);

  const build = ({ token, title, body, data }) => ({
    token,
    notification: { title, body },
    data,
    android: { priority: 'high' },
    apns: { headers: { 'apns-priority': '10' } },
  });

  return {
    // Resolves with the FCM message id, or rejects with an error whose `code` is an FCM code such as
    // 'messaging/registration-token-not-registered'.
    send: message => messaging.send(build(message)),

    // messages: [{ token, title, body, data }]. Returns [{ success, messageId?, error? }] in the same order.
    async sendMany(messages) {
      const results = [];
      for (let i = 0; i < messages.length; i += BATCH) {
        const res = await messaging.sendEach(messages.slice(i, i + BATCH).map(build));
        for (const r of res.responses) results.push({ success: r.success, messageId: r.messageId, error: r.error });
      }
      return results;
    },

    // Checks the credentials with FCM's validate-only mode: nothing is delivered.
    dryRun: () => messaging.send({ topic: 'ecoride-credential-check', notification: { title: 't', body: 'b' } }, true),
  };
}

module.exports = { createFcmSender };
