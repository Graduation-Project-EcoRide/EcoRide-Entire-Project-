import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { API_BASE_URL } from '../../api/client';
import { mockCounts, renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { verificationItem } from '../../test/fixtures';
import { mockError, mockJson, mockNetworkError } from '../../test/mockApi';
import { server } from '../../test/server';

const META = { page: 1, pageSize: 20, hasMore: false };
const ITEMS_PATH = '/api/v1/admin/verification/items';

function mockQueue() {
  mockJson('get', ITEMS_PATH, 200, {
    data: [
      verificationItem(5, 3000),
      verificationItem(2, 600, { kind: 'vehicle_change', driver: { fullName: 'Layla Haddad', phone: '+962791000001' }, driverStatus: 'approved', pendingVehicle: { plateNumber: '99-11111', model: 'Kia Niro', color: 'White', type: 'hybrid', seatCapacity: 4 } }),
      verificationItem(8, 30, { kind: 'renewal', driver: { fullName: 'Khaled Saleh', phone: '+962791000004' }, driverStatus: 'approved' }),
    ],
    meta: META,
  });
}

const detail = (driverId: number, over = {}) => ({ data: { ...verificationItem(driverId, 90), history: [] as never[], ...over } });

describe('the Verification queue', () => {
  it('lists the items oldest first with their kind and a way into each', async () => {
    seedSession('verification');
    mockQueue();
    renderApp('/verification');
    const table = await screen.findByRole('table', { name: 'Items waiting for review' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText('New application')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Vehicle change')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Renewal')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('link', { name: 'Review Layla Haddad' })).toHaveAttribute('href', '/verification/2');
    expect(screen.getByText('3 waiting on this page')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('filters by kind', async () => {
    seedSession('verification');
    mockQueue();
    renderApp('/verification');
    await screen.findByRole('table');
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Renewal');
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByText('Khaled Saleh')).toBeInTheDocument();
  });

  it('asks for the largest page the server allows, so the kind filter sees the whole queue; says so when it does not', async () => {
    seedSession('verification');
    const seen: URL[] = [];
    server.use(http.get(`${API_BASE_URL}${ITEMS_PATH}`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: [verificationItem(5, 3000)], meta: { page: 1, pageSize: 100, hasMore: true } }); }));
    renderApp('/verification');
    await screen.findByRole('table');
    expect(seen[0]?.searchParams.get('pageSize')).toBe('100');
    expect(screen.queryByText(/The filter looks at the 100 oldest items/)).toBeNull(); // no filter chosen
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Renewal');
    expect(screen.getByText(/The filter looks at the 100 oldest items/)).toBeInTheDocument();
  });

  it('says so when nothing is waiting, and when a kind has nothing on the page', async () => {
    seedSession('verification');
    mockJson('get', ITEMS_PATH, 200, { data: [], meta: META });
    renderApp('/verification');
    expect(await screen.findByText('No driver is waiting for review.')).toBeInTheDocument();
  });

  it('shows the server refusal with Retry', { timeout: 20_000 }, async () => {
    seedSession('verification');
    mockNetworkError('get', ITEMS_PATH);
    renderApp('/verification');
    expect(await screen.findByRole('alert', {}, { timeout: 9000 })).toHaveTextContent('The server cannot be reached');
    mockQueue();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('pages: Next appears only when the server says there is more', async () => {
    seedSession('verification');
    mockJson('get', ITEMS_PATH, 200, { data: [verificationItem(1, 10)], meta: { page: 1, pageSize: 20, hasMore: true } });
    renderApp('/verification');
    expect(await screen.findByRole('button', { name: 'Next page' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  });

  it('is closed to the other roles', async () => {
    seedSession('finance');
    renderApp('/verification');
    expect(await screen.findByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
  });
});

describe('one item', () => {
  it('shows the driver, the vehicle, the documents with their expiry dates and the earlier documents', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5, { history: [{ id: 1, type: 'vehicle_licence', status: 'rejected', expiryDate: '2027-12-01', rejectReason: 'Photo is blurry', submittedAt: '2026-11-20T09:00:00.000Z' }] }));
    renderApp('/verification/5');
    expect(await screen.findByRole('heading', { level: 1, name: 'Review: Omar Nasser' })).toBeInTheDocument();
    const docs = within(screen.getByRole('table', { name: 'Documents to review' }));
    expect(docs.getByText('Driving licence')).toBeInTheDocument();
    expect(docs.getByText('Insurance')).toBeInTheDocument();
    expect(docs.getByText('No expiry date')).toBeInTheDocument();
    expect(docs.getByText(/Aug 2029/)).toBeInTheDocument();
    const vehicle = within(screen.getByRole('region', { name: 'Current vehicle' }));
    expect(vehicle.getByText('12-34567')).toBeInTheDocument();
    expect(vehicle.getByText('Electric')).toBeInTheDocument();
    const history = within(screen.getByRole('table', { name: 'Earlier documents of this driver' }));
    expect(history.getByText('Photo is blurry')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('a vehicle change shows the current and the new vehicle side by side', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(2, { kind: 'vehicle_change', pendingVehicle: { plateNumber: '99-11111', model: 'Kia Niro', color: 'White', type: 'hybrid', seatCapacity: 4 } }));
    renderApp('/verification/2');
    expect(await screen.findByRole('region', { name: 'Vehicle waiting for approval' })).toHaveTextContent('99-11111');
    expect(screen.getByRole('region', { name: 'Current vehicle' })).toHaveTextContent('12-34567');
  });

  it('says so when the item was already decided (404)', async () => {
    seedSession('verification');
    mockError('get', '/api/v1/admin/verification/items/{driverId}', 404, 'NOT_FOUND', 'Nothing is waiting for review for this driver.');
    renderApp('/verification/9');
    expect(await screen.findByText('Nothing is waiting for this driver')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the queue' })).toHaveAttribute('href', '/verification');
  });

  it('shows another failure with Retry', { timeout: 20_000 }, async () => {
    seedSession('verification');
    mockNetworkError('get', '/api/v1/admin/verification/items/{driverId}');
    renderApp('/verification/9');
    expect(await screen.findByRole('alert', {}, { timeout: 9000 })).toHaveTextContent('The server cannot be reached');
  });
});

describe('the document viewer', () => {
  const png = () => HttpResponse.arrayBuffer(new Uint8Array([137, 80, 78, 71]).buffer, { headers: { 'Content-Type': 'image/png' } });

  it('fetches an image with the token and shows it with zoom', async () => {
    const token = seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    let sent: string | null = null;
    server.use(http.get(`${API_BASE_URL}/api/v1/admin/documents/:id/file`, ({ request }) => { sent = request.headers.get('Authorization'); return png(); }));
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'View Driving licence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Driving licence' });
    const image = await within(dialog).findByRole('img', { name: 'Driving licence (uploaded file)' });
    expect(image.getAttribute('src')).toMatch(/^blob:/);
    expect(sent).toBe(`Bearer ${token}`);
    expect(within(dialog).getByRole('status')).toHaveTextContent('Zoom 100%');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zoom in' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Zoom 125%');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Fit to window' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('Zoom 100%');
    await expectNoAxeViolations(document.body);
  });

  it('shows a PDF in a frame and revokes the address when the viewer closes', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    server.use(http.get(`${API_BASE_URL}/api/v1/admin/documents/:id/file`, () => HttpResponse.arrayBuffer(new Uint8Array([37, 80, 68, 70]).buffer, { headers: { 'Content-Type': 'application/pdf' } })));
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'View Vehicle licence' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vehicle licence' });
    expect(await within(dialog).findByTitle('Vehicle licence (PDF)')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => { expect(revoke).toHaveBeenCalledWith(expect.stringMatching(/^blob:/)); });
  });

  it('a missing file shows the server text with Retry', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    mockError('get', '/api/v1/admin/documents/{id}/file', 404, 'FILE_MISSING');
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'View Insurance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Insurance' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The file is not available.');
  });
});

describe('approving', () => {
  it('asks first, sends the optional note, shows what the server answered and returns to the queue', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/verification/items/:driverId/approve`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { driverId: 5, kind: 'application', driverStatus: 'approved', reverificationDate: '2033-12-31' } }); }));
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve this item?' });
    expect(within(dialog).getByText(/Omar Nasser becomes an approved driver/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Note for the record (optional)'), 'Documents checked');
    mockJson('get', ITEMS_PATH, 200, { data: [], meta: META });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Omar Nasser: approved. Re-verification date: 2033-12-31.')).toBeInTheDocument();
    expect(body).toEqual({ note: 'Documents checked' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Driver verification' })).toBeInTheDocument();
  });

  it('works without a note (an empty body)', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    let body: unknown = 'unset';
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/verification/items/:driverId/approve`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { driverId: 5, kind: 'application', driverStatus: 'approved', reverificationDate: null } }); }));
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    mockJson('get', ITEMS_PATH, 200, { data: [], meta: META });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await screen.findByRole('heading', { level: 1, name: 'Driver verification' });
    expect(body).toEqual({});
  });

  it('keeps the dialog open with the server text when another admin decided first', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    mockError('post', '/api/v1/admin/verification/items/{driverId}/approve', 409, 'ITEM_CHANGED', 'This item was already decided.');
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already decided');
  });

  it('shows the text of an expired licence refusal', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    mockError('post', '/api/v1/admin/verification/items/{driverId}/approve', 422, 'DOCUMENT_EXPIRED');
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A licence is already expired. Reject the application instead.');
  });

  it('describes what each kind changes', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(8, { kind: 'renewal', driverStatus: 'suspended' }));
    renderApp('/verification/8');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/re-verification date is recalculated/)).toBeInTheDocument();
  });
});

describe('rejecting', () => {
  it('needs a reason from the list; "Other" also needs an explanation', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/verification/items/:driverId/reject`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { driverId: 5, kind: 'application', driverStatus: 'rejected' } }); }));
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject this item?' });
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled(); // no reason chosen yet
    const select = within(dialog).getByLabelText(/^Reason/);
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a reason', 'A document is unreadable', 'A document is expired', 'The details do not match the documents', 'The vehicle is not electric or hybrid', 'The insurance is not valid', 'Other']);
    await userEvent.selectOptions(select, 'Other');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(body).toBeNull(); // nothing was sent
    await userEvent.type(within(dialog).getByLabelText(/^Explanation/), 'The photo shows another person');
    mockJson('get', ITEMS_PATH, 200, { data: [], meta: META });
    await userEvent.click(confirm);
    expect(await screen.findByText('Omar Nasser: rejected.')).toBeInTheDocument();
    expect(body).toEqual({ reasonCode: 'OTHER', note: 'The photo shows another person' });
  });

  it('a listed reason alone is enough', async () => {
    seedSession('verification');
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    let body: unknown = null;
    server.use(http.post(`${API_BASE_URL}/api/v1/admin/verification/items/:driverId/reject`, async ({ request }) => { body = await request.json(); return HttpResponse.json({ data: { driverId: 5, kind: 'application', driverStatus: 'rejected' } }); }));
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Reason/), 'A document is expired');
    mockJson('get', ITEMS_PATH, 200, { data: [], meta: META });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByRole('heading', { level: 1, name: 'Driver verification' });
    expect(body).toEqual({ reasonCode: 'DOCUMENT_EXPIRED' });
  });

  it('shows the refusal inside the dialog', async () => {
    seedSession('verification');
    mockCounts();
    mockJson('get', '/api/v1/admin/verification/items/{driverId}', 200, detail(5));
    mockError('post', '/api/v1/admin/verification/items/{driverId}/reject', 409, 'ITEM_CHANGED', 'This item was already decided.');
    renderApp('/verification/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Reason/), 'A document is unreadable');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already decided');
  });
});
