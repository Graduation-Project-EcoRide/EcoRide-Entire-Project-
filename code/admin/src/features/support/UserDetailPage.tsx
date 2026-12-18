import { Alert, Badge, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format';
import { ticketCategoryLabel } from '../../lib/labels';
import { banUser, fetchUser, reinstateUser, suspendUser, supportKeys } from './api';
import { ReasonAction } from './ReasonAction';

interface Wallet { balance?: string; held?: string; available?: string }
interface Rating { average?: number | null; count?: number }
interface Profile {
  id?: number; fullName?: string | null; phone?: string; status?: string; lastMode?: string | null; createdAt?: string; failedLogins?: number;
  wallet?: Wallet; rating?: { asDriver?: Rating | null; asPassenger?: Rating | null };
}
interface DriverInfo {
  status?: string; reverificationDate?: string | null; pendingVehicleChange?: unknown;
  vehicle?: { plateNumber?: string; model?: string; color?: string; type?: string; seatCapacity?: number } | null;
}

const ratingText = (r: Rating | null | undefined): string => {
  const x = t.support.user;
  return r?.average === null || r?.average === undefined || !r.count ? x.noRating : x.rating(r.average, r.count);
};

/** One user's file with the account actions (roadmap A6, step 4). */
export function UserDetailPage() {
  const x = t.support.user;
  const id = Number(useParams()['id']);
  const detail = useQuery({ queryKey: supportKeys.user(id), queryFn: () => fetchUser(id), enabled: Number.isInteger(id) && id > 0, retry: false });

  const back = (
    <Button component={Link} to="/support/users" variant="subtle" size="xs" w="fit-content">
      {x.back}
    </Button>
  );
  if (detail.isPending && detail.fetchStatus !== 'idle') return <LoadingState />;
  if (detail.isError || detail.data === undefined) {
    const gone = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <Stack gap="md">
        {back}
        {gone || detail.error === null ? <Alert color="gray">{x.notFound}</Alert> : <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
      </Stack>
    );
  }

  const data = detail.data;
  const user = (data.user ?? {}) as Profile;
  const driver = (data.driverProfile ?? null) as DriverInfo | null;
  const name = user.fullName ?? t.support.users.unnamed(id);
  const status = user.status ?? '';
  const statusName = status in t.support.userStatuses ? t.support.userStatuses[status as keyof typeof t.support.userStatuses] : status;
  const bookings = data.recentBookings ?? [];
  const rides = data.recentRides ?? [];
  const payments = (data.recentTransactions ?? []) as { id: number; type?: string; amount?: string; status?: string; createdAt?: string }[];
  const tickets = data.openTickets ?? [];
  const flags = data.flags ?? [];
  const canSuspend = status === 'active';
  const canBan = status === 'active' || status === 'suspended';
  const canReinstate = status === 'suspended';

  const answer = (action: string) => (res: { cancelledRideIds?: number[]; cancelledBookingIds?: number[] }) =>
    x.restricted(action, name, res.cancelledRideIds?.length ?? 0, res.cancelledBookingIds?.length ?? 0);

  const ticketList = (list: typeof tickets, label: string) => (
    <section aria-label={label}>
      <Title order={2} size="h4" mb="xs">
        {label}
      </Title>
      {list.length === 0 ? (
        <Text c="dimmed">{x.noTickets}</Text>
      ) : (
        <Stack gap={4} component="ul" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {list.map((tk) => (
            <li key={tk.id}>
              <Link to={`/support/tickets/${tk.id}`}>{x.ticketLine(tk.id ?? 0, ticketCategoryLabel(tk.category ?? ''), tk.priority ?? '', tk.status ?? '')}</Link>
            </li>
          ))}
        </Stack>
      )}
    </section>
  );

  return (
    <Stack gap="lg">
      {back}
      <Group gap="sm">
        <Title order={1}>{x.title(name)}</Title>
        <Badge variant="light" color={status === 'active' ? 'teal' : 'red'}>
          {statusName}
        </Badge>
      </Group>

      <Paper withBorder p="md" component="section" aria-label={x.profile}>
        <Title order={2} size="h4" mb="xs">
          {x.profile}
        </Title>
        <Table aria-label={x.profile}>
          <Table.Tbody>
            {([
              [x.fields.id, String(id)],
              [x.fields.phone, user.phone ?? ''],
              [x.fields.status, statusName],
              [x.fields.mode, user.lastMode ?? '—'],
              [x.fields.joined, formatDate(user.createdAt)],
              [x.fields.failedLogins, String(user.failedLogins ?? 0)],
              [x.fields.balance, formatMoney(user.wallet?.balance)],
              [x.fields.held, formatMoney(user.wallet?.held)],
              [x.fields.available, formatMoney(user.wallet?.available)],
              [x.fields.ratingDriver, ratingText(user.rating?.asDriver)],
              [x.fields.ratingPassenger, ratingText(user.rating?.asPassenger)],
            ] as const).map(([k, v]) => (
              <Table.Tr key={k}>
                <Table.Th scope="row" w="40%">
                  {k}
                </Table.Th>
                <Table.Td>{v}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>

      {driver ? (
        <Paper withBorder p="md" component="section" aria-label={x.driverSection}>
          <Title order={2} size="h4" mb="xs">
            {x.driverSection}
          </Title>
          <Table aria-label={x.driverSection}>
            <Table.Tbody>
              <Table.Tr>
                <Table.Th scope="row" w="40%">{x.driverFields.status}</Table.Th>
                <Table.Td>{driver.status ?? ''}</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th scope="row">{x.driverFields.vehicle}</Table.Th>
                <Table.Td>{[driver.vehicle?.model, driver.vehicle?.color, driver.vehicle?.type].filter(Boolean).join(', ') || '—'}</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th scope="row">{x.driverFields.plate}</Table.Th>
                <Table.Td>{driver.vehicle?.plateNumber ?? '—'}</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th scope="row">{x.driverFields.reverification}</Table.Th>
                <Table.Td>{formatDate(driver.reverificationDate)}</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th scope="row">{x.driverFields.pendingChange}</Table.Th>
                <Table.Td>{driver.pendingVehicleChange ? x.yes : x.no}</Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </Paper>
      ) : null}

      <Paper withBorder p="md" component="section" aria-label={x.actions}>
        <Title order={2} size="h4" mb="xs">
          {x.actions}
        </Title>
        <Group>
          {canSuspend ? (
            <ReasonAction
              label={x.suspend}
              title={x.suspendTitle}
              body={<Text>{x.suspendBody(name)}</Text>}
              confirmLabel={x.suspendConfirm}
              color="orange"
              reasonLabel={t.support.reasonLabel}
              run={async (reason) => answer(x.suspended)(await suspendUser(id, reason))}
            />
          ) : null}
          {canBan ? (
            <ReasonAction
              label={x.ban}
              title={x.banTitle}
              body={<Text>{x.banBody(name)}</Text>}
              confirmLabel={x.banConfirm}
              color="red"
              reasonLabel={t.support.reasonLabel}
              run={async (reason) => answer(x.banned)(await banUser(id, reason))}
            />
          ) : null}
          {canReinstate ? (
            <ReasonAction
              label={x.reinstate}
              title={x.reinstateTitle}
              body={<Text>{x.reinstateBody(name)}</Text>}
              confirmLabel={x.reinstateConfirm}
              reasonLabel={t.support.reasonLabel}
              run={async (reason) => {
                await reinstateUser(id, reason);
                return x.reinstated(name);
              }}
            />
          ) : null}
          {!canSuspend && !canBan && !canReinstate ? <Text c="dimmed">{statusName}</Text> : null}
        </Group>
      </Paper>

      {ticketList(tickets, x.openTickets)}
      {ticketList(flags, x.flags)}

      <section aria-label={x.bookings}>
        <Title order={2} size="h4" mb="xs">
          {x.bookings}
        </Title>
        {bookings.length === 0 ? (
          <Text c="dimmed">{x.none}</Text>
        ) : (
          <Table.ScrollContainer minWidth={560}>
            <Table aria-label={x.bookings}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.bookingColumns.id}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.status}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.route}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.fare}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.payment}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.ride}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {bookings.map((b) => (
                  <Table.Tr key={b.id}>
                    <Table.Td>{b.id}</Table.Td>
                    <Table.Td>{t.support.bookingStatuses[b.status]}</Table.Td>
                    <Table.Td>{b.pickup.address} → {b.dropoff.address}</Table.Td>
                    <Table.Td>{formatMoney(b.fare)}</Table.Td>
                    <Table.Td>{b.paymentStatus ? t.support.paymentStatuses[b.paymentStatus] : ''}</Table.Td>
                    <Table.Td>
                      {b.rideId ? (
                        <Link to={`/support/rides/${b.rideId}`} aria-label={x.openRide(b.rideId)}>
                          #{b.rideId}
                        </Link>
                      ) : null}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </section>

      <section aria-label={x.rides}>
        <Title order={2} size="h4" mb="xs">
          {x.rides}
        </Title>
        {rides.length === 0 ? (
          <Text c="dimmed">{x.none}</Text>
        ) : (
          <Table.ScrollContainer minWidth={560}>
            <Table aria-label={x.rides}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.rideColumns.id}</Table.Th>
                  <Table.Th scope="col">{x.rideColumns.status}</Table.Th>
                  <Table.Th scope="col">{x.rideColumns.route}</Table.Th>
                  <Table.Th scope="col">{x.rideColumns.departure}</Table.Th>
                  <Table.Th scope="col">{x.rideColumns.seats}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rides.map((r) => (
                  <Table.Tr key={r.id}>
                    <Table.Td>
                      <Link to={`/support/rides/${r.id}`} aria-label={x.openRide(r.id ?? 0)}>
                        #{r.id}
                      </Link>
                    </Table.Td>
                    <Table.Td>{r.status ? t.support.rideStatuses[r.status] : ''}</Table.Td>
                    <Table.Td>{r.startAddress} → {r.endAddress}</Table.Td>
                    <Table.Td>{formatDateTime(r.departureAt)}</Table.Td>
                    <Table.Td>{r.seatsAvailable}/{r.seatsTotal}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </section>

      <section aria-label={x.payments}>
        <Title order={2} size="h4" mb="xs">
          {x.payments}
        </Title>
        {payments.length === 0 ? (
          <Text c="dimmed">{x.none}</Text>
        ) : (
          <Table.ScrollContainer minWidth={500}>
            <Table aria-label={x.payments}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{t.support.ticket.paymentColumns.id}</Table.Th>
                  <Table.Th scope="col">{t.support.ticket.paymentColumns.type}</Table.Th>
                  <Table.Th scope="col">{t.support.ticket.paymentColumns.amount}</Table.Th>
                  <Table.Th scope="col">{t.support.ticket.paymentColumns.status}</Table.Th>
                  <Table.Th scope="col">{t.support.ticket.paymentColumns.when}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {payments.map((p) => (
                  <Table.Tr key={p.id}>
                    <Table.Td>{p.id}</Table.Td>
                    <Table.Td>{p.type}</Table.Td>
                    <Table.Td>{formatMoney(p.amount)}</Table.Td>
                    <Table.Td>{p.status}</Table.Td>
                    <Table.Td>{formatDateTime(p.createdAt)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </section>
    </Stack>
  );
}
