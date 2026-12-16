// Checks the Firebase credentials with a validate-only ("dry run") send: nothing is delivered to any phone.
//   npm run smoke:fcm
const { appConfig } = require('../src/config/app');
const { createFcmSender } = require('../src/integrations/push/fcm');

async function main() {
  const { firebaseServiceAccountPath } = appConfig();
  if (!firebaseServiceAccountPath) throw Object.assign(new Error('FIREBASE_SERVICE_ACCOUNT_PATH is not set in .env'), { code: 'config' });
  await createFcmSender({ serviceAccountPath: firebaseServiceAccountPath }).dryRun();
  console.log('FCM dry run OK (credentials valid, nothing delivered)');
}

main().then(() => process.exit(0), err => {
  console.error(`FCM dry run FAILED: ${err.code || ''} ${err.message}`.trim());
  process.exit(1);
});
