// Run by the e2e global setup with the backend as the working directory: signs a user token for each seed user the cross-app tests listen as,
// with the backend's own token code and database (ecoride_test, DB_NAME is set by the caller). It avoids one sign-in per user: the backend
// allows only 20 sign-ins per 15 minutes per address. Prints { "<userId>": "<token>" }. Never prints a secret.
const { appConfig } = require(process.cwd() + '/src/config/app');
const { createTokens } = require(process.cwd() + '/src/lib/tokens');
const { pool } = require(process.cwd() + '/src/db/pool');

(async () => {
  const config = appConfig();
  const tokens = createTokens({ userSecret: config.jwtUserSecret, adminSecret: config.jwtAdminSecret });
  const ids = process.argv.slice(2).map(Number);
  const [rows] = await pool.query('SELECT id, token_version FROM `user` WHERE id IN (?)', [ids]);
  const out = {};
  for (const row of rows) out[row.id] = tokens.signUserToken(row).token;
  process.stdout.write(JSON.stringify(out));
  await pool.end();
})().catch((error) => {
  process.stderr.write(String(error.message));
  process.exit(1);
});
