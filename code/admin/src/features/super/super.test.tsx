import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRequire } from 'node:module';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../api/client';
import { renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { mockNetworkError } from '../../test/mockApi';
import { server } from '../../test/server';
import { SETTING_KEYS, SETTING_RULES } from './api';

const META = { page: 1, pageSize: 20, hasMore: false };
const A = `${API_BASE_URL}/api/v1/admin`;
const getJson = (path: string, body: Record<string, unknown>, status = 200) => { server.use(http.get(`${API_BASE_URL}${path}`, () => HttpResponse.json(body, { status }))); };
const capture = (method: 'post' | 'put', path: string, answer: Record<string, unknown>, status = 200) => {
  const seen: { body: unknown } = { body: null };
  server.use(http[method](`${API_BASE_URL}${path}`, async ({ request }) => { seen.body = await request.json(); return HttpResponse.json(answer, { status }); }));
  return seen;
};

const SETTINGS = { commission_per_ride: '0.10', driver_min_balance: '5.00', ef_electric: '0.080', ef_hybrid: '0.110', ef_petrol: '0.170', match_radius_km: '1', rate_per_km_electric: '0.025', rate_per_km_hybrid: '0.050' };
const ADMINS = [
  { id: 1, fullName: 'Super Admin', username: 'super', role: 'super_admin', isActive: true },
  { id: 2, fullName: 'Support Admin', username: 'support', role: 'support', isActive: true },
  { id: 5, fullName: 'Old Support', username: 'support_old', role: 'support', isActive: false },
];

// The backend's own rules: the website must tell the admin exactly what the server will accept.
const backend = createRequire(import.meta.url)('../../../../backend/src/services/settingsService.js') as { RULES: Record<string, { pattern: RegExp; positive: boolean }>; KEYS: string[] };

describe('the settings rules', () => {
  it('list the same settings as the backend', () => {
    expect([...SETTING_KEYS].sort()).toEqual([...backend.KEYS].sort());
  });
  it.each(SETTING_KEYS)('%s: accepts and refuses exactly as the backend does', (key) => {
    const ours = SETTING_RULES[key];
    const theirs = backend.RULES[key]!;
    for (const sample of ['', '0', '0.0', '0.001', '0.10', '1.5', '12.345', '999.999', '1000', '5.00', '9999.99', '99.999', '100', '-1', 'abc', '1e3', '1.', '.5']) {
      const ok = (r: { pattern: RegExp; positive: boolean }) => r.pattern.test(sample) && (!r.positive || Number(sample) > 0);
      expect(ok(ours)).toBe(ok(theirs));
    }
  });
});

describe('Admins', () => {
  it('lists the accounts, hides Deactivate for yourself and for a deactivated one, and passes axe', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/admins', { data: ADMINS, meta: META });
    renderApp('/super/admins');
    const table = await screen.findByRole('table', { name: 'Admin accounts' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).queryByRole('button')).toBeNull();
    expect(within(rows[1]!).getByRole('button', { name: 'Deactivate Support Admin' })).toBeInTheDocument();
    expect(within(rows[2]!).queryByRole('button')).toBeNull();
    expect(within(rows[2]!).getByText('Deactivated')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('deactivates with a reason', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/admins', { data: ADMINS, meta: META });
    const seen = capture('post', '/api/v1/admin/admins/2/deactivate', { data: { ...ADMINS[1], isActive: false } });
    renderApp('/super/admins');
    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Support Admin' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate this admin?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(seen.body).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Left the team');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Support Admin was deactivated.')).toBeInTheDocument();
    expect(seen.body).toEqual({ reason: 'Left the team' });
  });

  it('refuses a bad username and password before asking the server, then creates the account after a confirmation', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/admins', { data: ADMINS, meta: META });
    const seen = capture('post', '/api/v1/admin/admins', { data: { id: 9, fullName: 'Finance Two', username: 'finance2', role: 'finance', isActive: true } }, 201);
    renderApp('/super/admins');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText(/^Full name/), 'Finance Two');
    await userEvent.type(screen.getByLabelText(/^Username/), 'Finance 2');
    await userEvent.type(screen.getByLabelText(/^First password/), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create the account' }));
    expect(await screen.findByText('Use 3 to 50 characters: a-z, 0-9, "_" and "."')).toBeInTheDocument();
    expect(screen.getByText('The password needs at least 8 characters')).toBeInTheDocument();
    expect(seen.body).toBeNull();
    await userEvent.clear(screen.getByLabelText(/^Username/));
    await userEvent.type(screen.getByLabelText(/^Username/), 'finance2');
    await userEvent.clear(screen.getByLabelText(/^First password/));
    await userEvent.type(screen.getByLabelText(/^First password/), 'Strong123');
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'Finance');
    await userEvent.click(screen.getByRole('button', { name: 'Create the account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create this admin account?' });
    expect(dialog).toHaveTextContent('Finance Two gets the account finance2 with the role Finance');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Finance Two can now sign in as finance2. Tell them to change the first password.')).toBeInTheDocument();
    expect(seen.body).toEqual({ fullName: 'Finance Two', username: 'finance2', password: 'Strong123', role: 'finance' });
  });

  it('shows the refusal when the username is taken', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/admins', { data: ADMINS, meta: META });
    server.use(http.post(`${A}/admins`, () => HttpResponse.json({ error: { code: 'USERNAME_TAKEN', message: 'x' } }, { status: 409 })));
    renderApp('/super/admins');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText(/^Full name/), 'Another');
    await userEvent.type(screen.getByLabelText(/^Username/), 'support');
    await userEvent.type(screen.getByLabelText(/^First password/), 'Strong123');
    await userEvent.click(screen.getByRole('button', { name: 'Create the account' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This username is already taken.');
  });

  it('shows the failure of the list', { timeout: 20_000 }, async () => {
    seedSession('super_admin');
    mockNetworkError('get', '/api/v1/admin/admins');
    renderApp('/super/admins');
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 9000 })).toBeInTheDocument();
  });

  it('keeps a Support admin out', async () => {
    seedSession('support');
    renderApp('/super/admins');
    expect(await screen.findByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
  });
});

describe('Settings', () => {
  it('shows the 8 values with their meaning and unit, and passes axe', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/settings', { data: SETTINGS });
    renderApp('/super/settings');
    const table = await screen.findByRole('table', { name: 'Settings' });
    expect(within(table).getAllByRole('row')).toHaveLength(9);
    const row = within(table).getByRole('row', { name: /Electric rate per km/ });
    expect(row).toHaveTextContent('0.025 JOD/km');
    await expectNoAxeViolations(document.body);
  });

  it('changes a rate: refuses a bad value, says existing rides keep their rate, and shows the previous value after saving', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/settings', { data: SETTINGS });
    const seen = capture('put', '/api/v1/admin/settings/rate_per_km_electric', { data: { key: 'rate_per_km_electric', value: '0.031', previous: '0.025' } });
    renderApp('/super/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Change Electric rate per km' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change Electric rate per km?' });
    expect(dialog).toHaveTextContent('Rides that already exist keep their own rate');
    const save = within(dialog).getByRole('button', { name: 'Save the change' });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/^New value/), '0.0315');
    expect(save).toBeDisabled(); // 4 decimals: the server would refuse
    await userEvent.clear(within(dialog).getByLabelText(/^New value/));
    await userEvent.type(within(dialog).getByLabelText(/^New value/), '0.031');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Fuel price fell');
    await userEvent.click(save);
    expect(await screen.findByText('Electric rate per km changed from 0.025 to 0.031 JOD/km.')).toBeInTheDocument();
    expect(seen.body).toEqual({ value: '0.031', reason: 'Fuel price fell' });
  });

  it('shows the refusal of the server', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/settings', { data: SETTINGS });
    server.use(http.put(`${A}/settings/:key`, () => HttpResponse.json({ error: { code: 'UNKNOWN_SETTING', message: 'x' } }, { status: 404 })));
    renderApp('/super/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Change Match radius' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^New value/), '2');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the change' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('There is no setting with that name.');
  });
});

describe('Broadcasts', () => {
  it('previews the notice, refuses a start less than 24 hours away, and sends the Jordan time as UTC', async () => {
    seedSession('super_admin');
    const seen = capture('post', '/api/v1/admin/broadcasts', { data: { recipients: 3 } }, 202);
    renderApp('/super/broadcasts');
    await userEvent.type(await screen.findByLabelText(/^Message/), 'The app is down for an update');
    const send = screen.getByRole('button', { name: 'Send the announcement' });
    expect(send).toBeDisabled();
    const soon = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
    await userEvent.type(screen.getByLabelText(/^Date/), soon);
    await userEvent.type(screen.getByLabelText(/^Start time/), '10:00');
    expect(await screen.findByText('The start must be at least 24 hours from now.')).toBeInTheDocument();
    expect(send).toBeDisabled();
    await userEvent.clear(screen.getByLabelText(/^Date/));
    await userEvent.type(screen.getByLabelText(/^Date/), '2099-01-10');
    await waitFor(() => { expect(send).toBeEnabled(); });
    expect(screen.getByRole('region', { name: 'What users will see' })).toHaveTextContent('(Jordan time): The app is down for an update');
    await expectNoAxeViolations(document.body);
    await userEvent.click(send);
    const dialog = await screen.findByRole('dialog', { name: 'Send this announcement to every user?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent. A push was tried for 3 phones.')).toBeInTheDocument();
    expect(seen.body).toEqual({ message: 'The app is down for an update', downtimeStartsAt: '2099-01-10T07:00:00.000Z' });
  });

  it('shows the refusal BROADCAST_TOO_LATE from the server', async () => {
    seedSession('super_admin');
    server.use(http.post(`${A}/broadcasts`, () => HttpResponse.json({ error: { code: 'BROADCAST_TOO_LATE', message: 'x' } }, { status: 422 })));
    renderApp('/super/broadcasts');
    await userEvent.type(await screen.findByLabelText(/^Message/), 'Update');
    await userEvent.type(screen.getByLabelText(/^Date/), '2099-01-10');
    await userEvent.type(screen.getByLabelText(/^Start time/), '10:00');
    await userEvent.click(screen.getByRole('button', { name: 'Send the announcement' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Maintenance must be announced at least 24 hours before it starts.');
  });
});

const entry = (id: number, over: Record<string, unknown> = {}) => ({ id, adminId: 1, adminUsername: 'super', action: 'update_setting', targetType: 'setting', targetId: null, reason: 'rate_per_km_electric: 0.025 -> 0.031. Fuel price fell', createdAt: '2026-12-18T09:00:00.000Z', ...over });

describe('Audit log', () => {
  it('shows the rows with the reason as written, and passes axe', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/audit-log', { data: [entry(2), entry(1, { action: 'deactivate_admin', targetType: 'admin', targetId: 5, reason: 'Left the team' })], meta: META });
    renderApp('/super/audit-log');
    const table = await screen.findByRole('table', { name: 'Audit log' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('rate_per_km_electric: 0.025 -> 0.031. Fuel price fell');
    expect(rows[1]).toHaveTextContent('admin #5');
    await expectNoAxeViolations(document.body);
  });

  it('sends the filters to the server, with Jordan dates turned into the times the days start', async () => {
    seedSession('super_admin');
    const seen: URL[] = [];
    server.use(http.get(`${A}/audit-log`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: [entry(1)], meta: META }); }));
    renderApp('/super/audit-log');
    await screen.findByRole('table');
    await userEvent.type(screen.getByLabelText('Action'), 'update_setting');
    await userEvent.type(screen.getByLabelText('Admin number'), '1');
    await userEvent.type(screen.getByLabelText('From (date)'), '2026-12-01');
    await userEvent.type(screen.getByLabelText('To (date, included)'), '2026-12-18');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => { expect(seen.length).toBeGreaterThan(1); });
    expect(Object.fromEntries(seen[seen.length - 1]!.searchParams)).toMatchObject({ action: 'update_setting', adminId: '1', from: '2026-11-30T21:00:00.000Z', to: '2026-12-18T21:00:00.000Z', page: '1' });
  });

  it('refuses a number that is not a number before asking the server', async () => {
    seedSession('super_admin');
    getJson('/api/v1/admin/audit-log', { data: [], meta: META });
    renderApp('/super/audit-log');
    expect(await screen.findByText('No row matches.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Admin number'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('Enter a whole number above 0')).toBeInTheDocument();
  });

  it('shows the failure of the list', { timeout: 20_000 }, async () => {
    seedSession('super_admin');
    mockNetworkError('get', '/api/v1/admin/audit-log');
    renderApp('/super/audit-log');
    expect(await screen.findByRole('button', { name: 'Try again' }, { timeout: 9000 })).toBeInTheDocument();
  });
});
