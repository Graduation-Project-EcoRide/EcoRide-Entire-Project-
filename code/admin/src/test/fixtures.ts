import type { components } from '../api/generated/schema';

type Topup = components['schemas']['FinanceTopup'];
type Item = components['schemas']['VerificationItem'];
type Ticket = components['schemas']['SupportQueueItem'];

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** A top-up waiting in the Finance queue, submitted `minutesAgo` minutes ago (overdue after 240). */
export const topup = (id: number, minutesAgo: number): Topup => ({
  id,
  user: { id: 10 + id, fullName: 'Sara Khalil', phone: '+962791000003', balance: '2.00', held: '1.00' },
  amount: '10.00',
  cliqReference: `CLQ-${id}`,
  transferAt: ago(minutesAgo + 5),
  submittedAt: ago(minutesAgo),
  ageMinutes: minutesAgo,
  overdue: minutesAgo > 240,
  proofUrl: `/api/v1/admin/finance/topups/${id}/proof`,
});

/** The shape of one pending withdrawal (the API description declares it inline, so it is typed from the answer). */
export const withdrawal = (id: number, minutesAgo: number) => ({
  id,
  user: { id: 20 + id, fullName: 'Layla Haddad', phone: '+962791000001', balance: '20.00', held: '0.00' },
  amount: '4.00',
  payoutName: 'Layla Haddad',
  payoutAlias: 'layla@cliq',
  requestedAt: ago(minutesAgo),
});

export const verificationItem = (driverId: number, minutesAgo: number, over: Partial<Item> = {}): Item => ({
  driverId,
  kind: 'application',
  submittedAt: ago(minutesAgo),
  driver: { fullName: 'Omar Nasser', phone: '+962791000002' },
  driverStatus: 'pending',
  vehicle: { plateNumber: '12-34567', model: 'Hyundai Ioniq', color: 'Grey', type: 'electric', seatCapacity: 4 },
  pendingVehicle: null,
  documents: [
    { id: driverId * 10 + 1, type: 'driving_licence', expiryDate: '2029-08-01', submittedAt: ago(minutesAgo), fileUrl: `/api/v1/admin/documents/${driverId * 10 + 1}/file` },
    { id: driverId * 10 + 2, type: 'vehicle_licence', expiryDate: '2027-12-01', submittedAt: ago(minutesAgo), fileUrl: `/api/v1/admin/documents/${driverId * 10 + 2}/file` },
    { id: driverId * 10 + 3, type: 'insurance', expiryDate: null, submittedAt: ago(minutesAgo), fileUrl: `/api/v1/admin/documents/${driverId * 10 + 3}/file` },
  ],
  ...over,
});

export const ticket = (id: number, minutesAgo: number, over: Partial<Ticket> = {}): Ticket => ({ id, category: 'payment_issue', priority: 'normal', status: 'open', createdAt: ago(minutesAgo), ...over });
