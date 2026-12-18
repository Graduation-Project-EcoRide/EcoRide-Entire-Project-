import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_USER_IDS, PREVIEW_PORT, PREVIEW_URL, API_PORT, API_URL, SEED_ADMINS, SEED_PASSENGER, SEED_DRIVER_APPLICANT, SEED_PASSWORD, TOKENS_FILE, WEB_PORT, WEB_URL, type SeedRole } from './config';

const here = path.dirname(fileURLToPath(import.meta.url));
const ADMIN = path.resolve(here, '..');
const BACKEND = path.resolve(ADMIN, '..', 'backend');

async function waitFor(url: string, name: string, child: ChildProcess, timeoutMs = 120_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`${name} stopped before it was ready (exit code ${child.exitCode}).`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${name} did not answer at ${url} within ${timeoutMs / 1000} s.`);
}

/** Signs the four seed admins in through the API and keeps their tokens for the tests that only need to be signed in. */
async function saveSeedTokens(): Promise<void> {
  const tokens: Record<string, string> = {};
  for (const role of Object.keys(SEED_ADMINS) as SeedRole[]) {
    const response = await fetch(`${API_URL}/api/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: SEED_ADMINS[role], password: SEED_PASSWORD }),
    });
    if (!response.ok) throw new Error(`The seed admin ${role} could not sign in (HTTP ${response.status}).`);
    tokens[role] = ((await response.json()) as { data: { token: string } }).data.token;
  }
  // the passenger of the live tests (the user sign-in shares the admin sign-in limit)
  const passenger = await fetch(`${API_URL}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(SEED_PASSENGER) });
  if (!passenger.ok) throw new Error(`The seed passenger could not sign in (HTTP ${passenger.status}).`);
  tokens.passenger = ((await passenger.json()) as { data: { token: string } }).data.token;
  // Nour Saleh (user 5), whose driver application is waiting in the seed: the phone of the Verification tests
  const nour = await fetch(`${API_URL}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: SEED_DRIVER_APPLICANT.phone, password: SEED_PASSWORD }) });
  if (!nour.ok) throw new Error(`The seed driver applicant could not sign in (HTTP ${nour.status}).`);
  tokens.applicant = ((await nour.json()) as { data: { token: string } }).data.token;
  // the other seed users the cross-app tests listen as: tokens made with the backend's own code, not by signing in (the sign-in limit)
  const minted = spawnSync(process.execPath, [path.join(ADMIN, 'e2e', 'mint-tokens.cjs'), ...SEED_USER_IDS.map(String)], { cwd: BACKEND, encoding: 'utf8', env: { ...process.env, DB_NAME: 'ecoride_test' } });
  if (minted.status !== 0) throw new Error(`Making the user tokens failed: ${minted.stderr}`);
  const byId = JSON.parse(minted.stdout) as Record<string, string>;
  for (const id of SEED_USER_IDS) tokens[`user${String(id)}`] = byId[String(id)] ?? '';
  fs.mkdirSync(path.dirname(path.join(ADMIN, TOKENS_FILE)), { recursive: true });
  fs.writeFileSync(path.join(ADMIN, TOKENS_FILE), JSON.stringify(tokens));
}

/**
 * The stack every end-to-end test runs against (roadmap A-1.6, A-3.5):
 *  1. ecoride_test is rebuilt with the seed (schema + seed admins and users); the real database is never touched;
 *  2. the backend starts on its own port, on ecoride_test, with the scheduler off and the website's origin allowed (CORS);
 *  3. the website starts on its own port, pointed at that backend.
 *  4. each seed admin signs in once and the tokens are kept in a file, because the backend allows only 20 sign-ins per 15 minutes per address.
 * The returned function stops both. Note: this resets ecoride_test, like `npm test` in code/backend.
 */
export default async function globalSetup(): Promise<() => void> {
  const reset = spawnSync(process.execPath, ['scripts/reset-db.js', 'ecoride_test', '--seed'], { cwd: BACKEND, encoding: 'utf8' });
  if (reset.status !== 0) throw new Error(`Rebuilding ecoride_test failed:\n${reset.stdout}\n${reset.stderr}`);

  const backend = spawn(process.execPath, ['src/server.js'], {
    cwd: BACKEND,
    env: { ...process.env, DB_NAME: 'ecoride_test', SCHEDULER_ENABLED: 'false', PORT: String(API_PORT), CORS_ORIGINS: `${WEB_URL},${PREVIEW_URL}`, OTP_TRANSPORT: 'console', NODE_ENV: 'development' },
    stdio: 'ignore',
  });
  const web = spawn(process.execPath, [path.join(ADMIN, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(WEB_PORT), '--strictPort', '--bypass-lock'], {
    cwd: ADMIN,
    env: { ...process.env, VITE_API_BASE_URL: API_URL, VITE_CACHE_DIR: 'node_modules/.vite-e2e' },
    stdio: 'ignore',
  });
  // the production build, served with the production security headers, for the CSP test
  const vite = path.join(ADMIN, 'node_modules', 'vite', 'bin', 'vite.js');
  const buildEnv = { ...process.env, VITE_API_BASE_URL: API_URL, VITE_CACHE_DIR: 'node_modules/.vite-e2e' };
  const built = spawnSync(process.execPath, [vite, 'build', '--outDir', 'dist-e2e', '--emptyOutDir'], { cwd: ADMIN, env: buildEnv, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`Building the website for the CSP test failed:\n${built.stdout}\n${built.stderr}`);
  const preview = spawn(process.execPath, [vite, 'preview', '--port', String(PREVIEW_PORT), '--strictPort', '--outDir', 'dist-e2e'], { cwd: ADMIN, env: buildEnv, stdio: 'ignore' });
  const stop = () => {
    backend.kill();
    web.kill();
    preview.kill();
  };
  try {
    await waitFor(`${API_URL}/api/v1/health`, 'The backend', backend);
    await waitFor(WEB_URL, 'The website', web);
    await waitFor(PREVIEW_URL, 'The built website', preview);
    await saveSeedTokens();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
