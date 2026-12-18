import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { API_BASE_URL } from '../../api/client';
import { renderApp, seedSession } from '../../test/auth';
import { expectNoAxeViolations } from '../../test/axe';
import { mockNetworkError } from '../../test/mockApi';
import { server } from '../../test/server';
import { csvCell, toCsv } from './csv';
import { isDay, lastMonth, monthsOf, thisMonth, thisYear } from './ranges';

const A = `${API_BASE_URL}/api/v1/admin/reports`;

describe('the date ranges (Jordan dates)', () => {
  it('this month, last month and this year', () => {
    expect(thisMonth('2026-12-18')).toEqual({ from: '2026-12-01', to: '2026-12-18' });
    expect(lastMonth('2026-12-18')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(lastMonth('2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(lastMonth('2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(thisYear('2026-12-18')).toEqual({ from: '2026-01-01', to: '2026-12-18' });
  });
  it('knows real dates', () => {
    expect(['2026-12-18', '2028-02-29'].every(isDay)).toBe(true);
    expect(['', '2026-13-01', '2026-02-30', '18/12/2026', '2026-1-1'].some(isDay)).toBe(false);
  });
  it('splits a range into the months it touches, clipped to the range', () => {
    expect(monthsOf({ from: '2026-11-15', to: '2027-01-10' })).toEqual([
      { from: '2026-11-15', to: '2026-11-30', label: '2026-11' },
      { from: '2026-12-01', to: '2026-12-31', label: '2026-12' },
      { from: '2027-01-01', to: '2027-01-10', label: '2027-01' },
    ]);
    expect(monthsOf({ from: '2026-12-05', to: '2026-12-05' })).toHaveLength(1);
  });
});

describe('the CSV text', () => {
  it('quotes commas, quotes and line breaks and ends each line with CRLF', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(toCsv(['A', 'B'], [[1, 'x']])).toBe('A,B\r\n1,x\r\n');
  });
  it('keeps a number as it is but defuses text a spreadsheet would run as a formula', () => {
    expect(csvCell('-1.45')).toBe('-1.45');
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1 and more')).toBe("'+1 and more");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });
});

const revenue = (over: Record<string, unknown> = {}) => ({ data: { from: '2026-12-01', to: '2026-12-18', revenue: '0.60', gross: '0.70', reversed: '0.10', ridesCharged: 7, reversals: 1, noData: false, ...over } });
const carbonRide = (id: number) => ({ rideId: id, vehicleType: 'electric', actualKm: 10, passengerKm: 10, personKm: 20, baselineKg: 3.4, actualKg: 0.8, avoidedKg: 2.6 });

function mockReports(over: { revenue?: unknown; users?: unknown; rides?: unknown; carbon?: unknown } = {}) {
  server.use(
    http.get(`${A}/revenue`, () => HttpResponse.json(over.revenue ?? revenue())),
    http.get(`${A}/active-users`, () => HttpResponse.json(over.users ?? { data: { from: '2026-12-01', to: '2026-12-18', windowStart: '2025-12-18T21:00:00.000Z', windowEnd: '2026-12-18T21:00:00.000Z', activeUsers: 5, noData: false } })),
    http.get(`${A}/completed-rides`, () => HttpResponse.json(over.rides ?? { data: { from: '2026-12-01', to: '2026-12-18', total: 4, byVehicleType: { electric: 3, hybrid: 1 }, noData: false } })),
    http.get(`${A}/carbon`, () =>
      HttpResponse.json(over.carbon ?? { data: { from: '2026-12-01', to: '2026-12-18', factors: { ef_petrol: '0.170', ef_hybrid: '0.110', ef_electric: '0.080' }, totals: { rides: 2, actualKm: 20, passengerKm: 20, personKm: 40, baselineKg: 6.8, actualKg: 1.6, avoidedKg: 5.2, co2PerPersonKm: 0.04, petrolFactor: 0.17, percentBelowPetrol: 76.5 }, rides: [carbonRide(1), carbonRide(2)], noData: false } }),
    ),
  );
}

describe('Reports', () => {
  it('Finance sees all four reports with the numbers as sent, the chart label and the monthly table, and passes axe', async () => {
    seedSession('finance');
    mockReports();
    renderApp('/reports');
    expect(await screen.findByRole('region', { name: 'Revenue' })).toBeInTheDocument();
    const rev = screen.getByRole('region', { name: 'Revenue' });
    expect((await within(rev).findAllByText('0.60 JOD')).length).toBeGreaterThan(0);
    expect(within(rev).getByRole('img', { name: /Chart of the Revenue report/ })).toBeInTheDocument();
    expect(await within(rev).findByRole('table', { name: 'By month' })).toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'Active users' })).findByText('5')).toBeInTheDocument();
    const rides = screen.getByRole('region', { name: 'Completed rides' });
    expect(await within(rides).findByText('Electric', { selector: 'td' })).toBeInTheDocument();
    const carbon = screen.getByRole('region', { name: 'Carbon reduction' });
    expect(await within(carbon).findByText(/petrol 0.170, hybrid 0.110, electric 0.080/)).toBeInTheDocument();
    expect(within(carbon).getByRole('table', { name: 'Rides in the range' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('asks for the months of the range with only from and to (the server refuses any other parameter)', async () => {
    seedSession('finance');
    const seen: URL[] = [];
    mockReports();
    server.use(http.get(`${A}/revenue`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json(revenue()); }));
    renderApp('/reports');
    await userEvent.click(await screen.findByRole('button', { name: 'This year' }));
    await waitFor(() => { expect(seen.length).toBeGreaterThan(2); });
    expect(seen.every((u) => [...u.searchParams.keys()].sort().join() === 'from,to')).toBe(true);
    const months = seen.map((u) => u.searchParams.get('from')?.slice(0, 7));
    expect(months).toContain('2026-01');
  });

  it('active users: the window ends on the last day of the range, which is included (the server sends the moment after it)', async () => {
    seedSession('support');
    mockReports({ users: { data: { from: '2026-12-01', to: '2026-12-31', windowStart: '2025-12-31T21:00:00.000Z', windowEnd: '2026-12-31T21:00:00.000Z', activeUsers: 5, noData: false } } });
    renderApp('/reports');
    const card = await screen.findByRole('region', { name: 'Active users' });
    expect(await within(card).findByText('Until (included)')).toBeInTheDocument();
    expect(card).toHaveTextContent(/31 Dec 2026/);
    expect(card).not.toHaveTextContent(/01 Jan 2027/);
    expect(card).toHaveTextContent(/01 Jan 2026/);
  });

  it('a Support admin does not get the revenue report and the server is not asked for it', async () => {
    seedSession('support');
    let asked = false;
    mockReports();
    server.use(http.get(`${A}/revenue`, () => { asked = true; return HttpResponse.json(revenue()); }));
    renderApp('/reports');
    expect(await screen.findByRole('region', { name: 'Active users' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Revenue' })).toBeNull();
    expect(asked).toBe(false);
  });

  it('says "No data" for an empty range, in every report', async () => {
    seedSession('super_admin');
    mockReports({
      revenue: revenue({ revenue: '0.00', gross: '0.00', reversed: '0.00', ridesCharged: 0, reversals: 0, noData: true }),
      users: { data: { from: 'a', to: 'b', windowStart: '2025-12-18T21:00:00.000Z', windowEnd: '2026-12-18T21:00:00.000Z', activeUsers: 0, noData: true } },
      rides: { data: { from: 'a', to: 'b', total: 0, byVehicleType: {}, noData: true } },
      carbon: { data: { from: 'a', to: 'b', factors: {}, totals: {}, rides: [], noData: true } },
    });
    renderApp('/reports');
    await waitFor(() => { expect(screen.getAllByText('No data in this range.')).toHaveLength(4); });
    expect(screen.queryByRole('button', { name: /as CSV/ })).toBeNull(); // nothing to save
  });

  it('a quick choice and the date form send the Jordan dates to the server', async () => {
    seedSession('support');
    const seen: URL[] = [];
    mockReports();
    server.use(http.get(`${A}/completed-rides`, ({ request }) => { seen.push(new URL(request.url)); return HttpResponse.json({ data: { from: 'a', to: 'b', total: 0, byVehicleType: {}, noData: true } }); }));
    renderApp('/reports');
    await userEvent.click(await screen.findByRole('button', { name: 'Last month' }));
    await waitFor(() => { expect(seen.length).toBeGreaterThan(1); });
    const last = seen[seen.length - 1]!.searchParams;
    expect(last.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    await userEvent.clear(screen.getByLabelText('From (date)'));
    await userEvent.type(screen.getByLabelText('From (date)'), '2026-01-05');
    await userEvent.clear(screen.getByLabelText('To (date, included)'));
    await userEvent.type(screen.getByLabelText('To (date, included)'), '2026-01-20');
    await userEvent.click(screen.getByRole('button', { name: 'Show the reports' }));
    await waitFor(() => { expect(Object.fromEntries(seen[seen.length - 1]!.searchParams)).toEqual({ from: '2026-01-05', to: '2026-01-20' }); });
  });

  it('refuses a start after the end before asking the server', async () => {
    seedSession('support');
    mockReports();
    renderApp('/reports');
    await screen.findByRole('region', { name: 'Active users' });
    await userEvent.clear(screen.getByLabelText('From (date)'));
    await userEvent.type(screen.getByLabelText('From (date)'), '2026-12-20');
    await userEvent.clear(screen.getByLabelText('To (date, included)'));
    await userEvent.type(screen.getByLabelText('To (date, included)'), '2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Show the reports' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The start date must not be after the end date.');
  });

  it('saves a report as CSV made from the data on screen', async () => {
    seedSession('super_admin');
    mockReports();
    let blob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blob = b as Blob; return 'blob:test'; });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderApp('/reports');
    await userEvent.click(await screen.findByRole('button', { name: 'Save as CSV: Completed rides' }));
    expect(click).toHaveBeenCalled();
    const file = blob as unknown as Blob;
    expect([...new Uint8Array(await file.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // the byte-order mark Excel needs
    expect(await file.text()).toBe('Vehicle type,Rides\r\nElectric,3\r\nHybrid,1\r\nTotal,4\r\n');
  });

  it('shows the failure of a report with Try again', { timeout: 20_000 }, async () => {
    seedSession('support');
    mockReports();
    mockNetworkError('get', '/api/v1/admin/reports/carbon');
    renderApp('/reports');
    const carbon = await screen.findByRole('region', { name: 'Carbon reduction' });
    expect(await within(carbon).findByRole('button', { name: 'Try again' }, { timeout: 9000 })).toBeInTheDocument();
  });
});
