import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { io } from 'socket.io-client';
import { API_URL, SEED_ADMINS, SEED_PASSWORD, TOKENS_FILE, TOKEN_STORAGE_KEY, type SeedRole } from './config';

const ADMIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The signed-in admin as the API answers it. */
export interface AdminMe {
  id: number;
  fullName: string;
  username: string;
  role: string;
}

/** The token of a seed admin, signed in once by the global setup (a sign-in costs one of the 20 the backend allows per 15 minutes). */
export function tokenFor(role: SeedRole): string {
  const tokens = JSON.parse(fs.readFileSync(path.join(ADMIN_DIR, TOKENS_FILE), 'utf8')) as Record<string, string>;
  const token = tokens[role];
  if (token === undefined) throw new Error(`No saved token for ${role}.`);
  return token;
}

/** Signs an admin in through the API. Costs one sign-in of the limit, so tests use `tokenFor` unless they test the sign-in itself. */
export async function apiLogin(username: string, password: string): Promise<{ status: number; token: string | null }> {
  const response = await fetch(`${API_URL}/api/v1/admin/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) return { status: response.status, token: null };
  return { status: response.status, token: ((await response.json()) as { data: { token: string } }).data.token };
}

/** The token of the seed passenger. */
export function passengerToken(): string {
  const tokens = JSON.parse(fs.readFileSync(path.join(ADMIN_DIR, TOKENS_FILE), 'utf8')) as Record<string, string>;
  const token = tokens.passenger;
  if (token === undefined) throw new Error('No saved token for the passenger.');
  return token;
}

export interface Counts {
  pendingVerificationItems: number;
  pendingTopups: number;
  overdueTopups: number;
  pendingWithdrawals: number;
  openTickets: number;
  openDisputes: number;
}

/** The dashboard counts as the server has them now (what the badges must come to). */
export async function apiCounts(role: SeedRole): Promise<Counts> {
  const response = await fetch(`${API_URL}/api/v1/admin/dashboard/counts`, { headers: { Authorization: `Bearer ${tokenFor(role)}` } });
  if (!response.ok) throw new Error(`GET /admin/dashboard/counts answered HTTP ${response.status}.`);
  return ((await response.json()) as { data: Counts }).data;
}

// a 1x1 PNG: the smallest valid proof of a transfer
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let reference = 0;

/** The passenger submits a CliQ top-up, as the mobile app does: the Finance queue grows and the backend tells the Finance admins. */
export async function submitTopup(amount = '5.00'): Promise<string> {
  const cliqReference = `CQ-E2E-${Date.now()}-${(reference += 1)}`;
  const form = new FormData();
  form.append('amount', amount);
  form.append('cliqReference', cliqReference);
  form.append('transferAt', new Date(Date.now() - 60_000).toISOString());
  form.append('proof', new Blob([PNG], { type: 'image/png' }), 'proof.png');
  const response = await fetch(`${API_URL}/api/v1/wallet/topups`, { method: 'POST', headers: { Authorization: `Bearer ${passengerToken()}` }, body: form });
  if (response.status !== 201) throw new Error(`Submitting the top-up failed (HTTP ${response.status}): ${await response.text()}`);
  return cliqReference;
}

/** The passenger opens a support ticket (an account problem needs no booking). */
export async function submitTicket(): Promise<void> {
  const response = await fetch(`${API_URL}/api/v1/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passengerToken()}` },
    body: JSON.stringify({ category: 'account_problem', description: 'E2E: a ticket raised while the admin website is open.' }),
  });
  if (response.status !== 201) throw new Error(`Opening the ticket failed (HTTP ${response.status}): ${await response.text()}`);
}

export async function apiMeStatus(token: string): Promise<number> {
  return (await fetch(`${API_URL}/api/v1/admin/me`, { headers: { Authorization: `Bearer ${token}` } })).status;
}

export async function apiMe(token: string): Promise<AdminMe> {
  const response = await fetch(`${API_URL}/api/v1/admin/me`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`GET /admin/me answered HTTP ${response.status}.`);
  return ((await response.json()) as { data: AdminMe }).data;
}

/** A Super Admin makes a throwaway admin, so a test that revokes or changes its credentials never touches the seed admins. */
export async function createAdmin(username: string, role: SeedRole, password = SEED_PASSWORD): Promise<void> {
  const response = await fetch(`${API_URL}/api/v1/admin/admins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor('super_admin')}` },
    body: JSON.stringify({ fullName: `E2E ${username}`, username, password, role }),
  });
  if (response.status !== 201) throw new Error(`Creating the admin ${username} failed (HTTP ${response.status}): ${await response.text()}`);
}

/**
 * Opens the website already signed in, as if the admin had signed in earlier in this tab: the token goes into sessionStorage (where
 * the website keeps it) and the page is loaded again. Nothing is injected on later loads, so a test can log out and refresh.
 */
/**
 * Resolves when the page has opened its live connection to the server. Events are not replayed, so a test that makes something happen
 * must wait for this first. (Socket.io connects over polling and then upgrades to a WebSocket: the upgrade comes after the connection.)
 */
export function liveConnection(page: Page): Promise<unknown> {
  return page.waitForEvent('websocket', { predicate: (socket) => socket.url().includes('/socket.io/') });
}

export async function openAs(page: Page, token: string, route = '/'): Promise<void> {
  await page.goto('/sign-in');
  await page.evaluate(([key, value]) => { sessionStorage.setItem(key as string, value as string); }, [TOKEN_STORAGE_KEY, token]);
  await page.goto(route);
}

/** Signs in through the sign-in page, like an admin does. */
export async function signInThroughThePage(page: Page, username: string, password: string): Promise<void> {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export const seedUsername = (role: SeedRole): string => SEED_ADMINS[role];

/** Runs axe-core in the real browser (colour contrast included, which jsdom cannot measure) and fails on any violation. */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  const source = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  await page.evaluate(source); // defines window.axe
  const violations = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: () => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: unknown[] }[] }[] }> } }).axe;
    const results = await axe.run();
    return results.violations.map((v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  expect(violations).toEqual([]);
}

/** The token of Nour Saleh, the seed driver applicant. */
export function applicantToken(): string {
  const tokens = JSON.parse(fs.readFileSync(path.join(ADMIN_DIR, TOKENS_FILE), 'utf8')) as Record<string, string>;
  const token = tokens.applicant;
  if (token === undefined) throw new Error('No saved token for the applicant.');
  return token;
}

/** What the phone knows about the driver: the application status and the vehicle waiting for review. */
export async function apiDriverProfile(token: string): Promise<{ status: string; pendingVehicle: unknown }> {
  const response = await fetch(`${API_URL}/api/v1/driver/profile`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`GET /driver/profile answered HTTP ${response.status}.`);
  return ((await response.json()) as { data: { status: string; pendingVehicle: unknown } }).data;
}

/**
 * The seed has rows for the pending driver documents but no files (the backend then answers FILE_MISSING). This writes a small PNG at
 * each path, so the document viewer has something to show. The backend keeps its private files in code/backend/storage (git-ignored).
 */
export function writeSeedDocumentFiles(): void {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const storage = path.resolve(ADMIN_DIR, '..', 'backend', 'storage');
  for (const file of ['documents/2/vehicle_licence_new.jpg', 'documents/2/insurance_new.jpg', 'documents/5/driving_licence.jpg', 'documents/5/vehicle_licence.jpg', 'documents/5/insurance.jpg', 'proofs/topup_9.png']) {
    const target = path.join(storage, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, png);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The phone's side (roadmap A9): what a user's app would receive and read after an admin acts on the website.
// ---------------------------------------------------------------------------------------------------------------------

/** The token of a seed user, made by the global setup with the backend's own code. */
export function userToken(userId: number): string {
  const tokens = JSON.parse(fs.readFileSync(path.join(ADMIN_DIR, TOKENS_FILE), 'utf8')) as Record<string, string>;
  const token = tokens[`user${String(userId)}`];
  if (!token) throw new Error(`No saved token for user ${String(userId)}.`);
  return token;
}

/** A new token for a seed user with its current token version (after a suspension the saved one is revoked). */
export function freshUserToken(userId: number): string {
  const minted = spawnSync(process.execPath, [path.join(ADMIN_DIR, 'e2e', 'mint-tokens.cjs'), String(userId)], {
    cwd: path.resolve(ADMIN_DIR, '..', 'backend'),
    encoding: 'utf8',
    env: { ...process.env, DB_NAME: 'ecoride_test' },
  });
  if (minted.status !== 0) throw new Error(`Making a token failed: ${minted.stderr}`);
  return (JSON.parse(minted.stdout) as Record<string, string>)[String(userId)] ?? '';
}

/** A request to the API as a user, as the mobile app makes it. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller says what the endpoint answers, as with openapi-fetch
export async function asUser<T>(token: string, apiPath: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T }> {
  const response = await fetch(`${API_URL}/api/v1${apiPath}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await response.text();
  return { status: response.status, data: (text ? (JSON.parse(text) as { data: T }).data : null) as T };
}

export interface PhoneNotification {
  type: string;
  params: Record<string, unknown>;
}

export interface Phone {
  /** Every notification received so far, oldest first. */
  notifications: PhoneNotification[];
  /** Every event of another name (booking:updated, ride:updated, settings:updated) with its payload. */
  events: { name: string; payload: unknown }[];
  /** Waits (up to 10 s) for a notification of this type and returns it. */
  waitFor: (type: string) => Promise<PhoneNotification>;
  /** Waits (up to 10 s) for an event of this name. */
  waitForEvent: (name: string) => Promise<unknown>;
  /** True once the server closed this socket (a revoked token). */
  closedByServer: () => boolean;
  close: () => void;
}

/** Opens the socket of a user's app (the same token and the same events as the mobile app) and collects what arrives. */
export async function openPhone(token: string): Promise<Phone> {
  const socket = io(API_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
  const notifications: PhoneNotification[] = [];
  const events: { name: string; payload: unknown }[] = [];
  let closed = false;
  socket.on('notification', (n: PhoneNotification) => notifications.push(n));
  socket.onAny((name: string, payload: unknown) => {
    if (name !== 'notification') events.push({ name, payload });
  });
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') closed = true;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', (error) => { reject(error); });
  });
  const until = async <T>(find: () => T | undefined, what: string): Promise<T> => {
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      const found = find();
      if (found !== undefined) return found;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`The phone never received ${what}. It received: ${JSON.stringify(notifications.map((n) => n.type))}.`);
  };
  return {
    notifications,
    events,
    waitFor: (type) => until(() => notifications.find((n) => n.type === type), `the notification ${type}`),
    waitForEvent: async (name) => (await until(() => events.find((e) => e.name === name), `the event ${name}`)).payload,
    closedByServer: () => closed,
    close: () => { socket.close(); },
  };
}
