import { Alert, Badge, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatMoney, formatRate } from '../../lib/format';
import { fetchRide, forceCancelRide, supportKeys } from './api';
import { ActionButton } from '../../components/ActionButton';
import { useRefreshSupport } from './useRefresh';

const CANCELLABLE = ['available', 'full', 'in_progress'];
const OPEN_BOOKING = ['pending', 'accepted', 'on_board'];

/** One ride with its bookings, and the force-cancel (roadmap A6, step 5). */
export function RideDetailPage() {
  const x = t.support.ride;
  const id = Number(useParams()['id']);
  const detail = useQuery({ queryKey: supportKeys.ride(id), queryFn: () => fetchRide(id), enabled: Number.isInteger(id) && id > 0, retry: false });
  const refresh = useRefreshSupport();
  const navigate = useNavigate();

  // a ride is opened from a ticket or from a user's file: Back returns there (or to the tickets when the page was opened directly)
  const cameFromThisSite = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  const back = (
    <Button variant="subtle" size="xs" w="fit-content" onClick={() => { void (cameFromThisSite ? navigate(-1) : navigate('/support/tickets')); }}>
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

  const ride = detail.data.ride;
  const bookings = detail.data.bookings ?? [];
  const status = ride?.status ?? '';
  const open = bookings.filter((b) => OPEN_BOOKING.includes(b.status)).length;
  const cancelledBy = ride?.cancelledBy ?? null;

  return (
    <Stack gap="lg">
      {back}
      <Group gap="sm">
        <Title order={1}>{x.title(id)}</Title>
        <Badge variant="light">{status ? t.support.rideStatuses[status] : ''}</Badge>
      </Group>

      <Paper withBorder p="md" component="section" aria-label={x.details}>
        <Title order={2} size="h4" mb="xs">
          {x.details}
        </Title>
        <Table aria-label={x.details}>
          <Table.Tbody>
            {([
              [x.fields.status, status ? t.support.rideStatuses[status] : ''],
              [x.fields.route, `${ride?.start.address ?? ''} → ${ride?.end.address ?? ''}`],
              [x.fields.departure, formatDateTime(ride?.departureAt)],
              [x.fields.arrival, formatDateTime(ride?.estArrivalAt)],
              [x.fields.seats, `${String(ride?.seatsAvailable ?? '')}/${String(ride?.seatsTotal ?? '')}`],
              [x.fields.rate, formatRate(ride?.ratePerKm)],
              [x.fields.vehicle, ride ? t.verification.vehicleTypes[ride.vehicleType] : '—'],
              ...(cancelledBy ? ([[x.fields.cancelledBy, x.cancelledBy[cancelledBy]], [x.fields.cancelReason, ride?.cancelReason ?? '—']] as const) : []),
            ] as readonly (readonly [string, string])[]).map(([k, v]) => (
              <Table.Tr key={k}>
                <Table.Th scope="row" w="40%">
                  {k}
                </Table.Th>
                <Table.Td>{v}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        {CANCELLABLE.includes(status) ? (
          <Group mt="md">
            <ActionButton
              label={x.cancel}
              title={x.cancelTitle}
              body={<Text>{x.cancelBody(id, open)}</Text>}
              confirmLabel={x.cancelConfirm}
              color="red"
              refresh={refresh}
              reasonLabel={t.support.reasonLabel}
              run={async (reason) => {
                const res = await forceCancelRide(id, reason);
                return x.cancelled(id, res.cancelledBookingIds.length);
              }}
            />
          </Group>
        ) : null}
      </Paper>

      <section aria-label={x.bookings}>
        <Title order={2} size="h4" mb="xs">
          {x.bookings}
        </Title>
        {bookings.length === 0 ? (
          <Text c="dimmed">{x.noBookings}</Text>
        ) : (
          <Table.ScrollContainer minWidth={500}>
            <Table aria-label={x.bookings}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.bookingColumns.id}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.passenger}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.status}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.payment}</Table.Th>
                  <Table.Th scope="col">{x.bookingColumns.fare}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {bookings.map((b) => (
                  <Table.Tr key={b.id}>
                    <Table.Td>{b.id}</Table.Td>
                    <Table.Td>
                      {b.passenger ? <Link to={`/support/users/${b.passenger.id}`}>{b.passenger.fullName ?? t.support.users.unnamed(b.passenger.id ?? 0)}</Link> : '—'}
                    </Table.Td>
                    <Table.Td>{t.support.bookingStatuses[b.status]}</Table.Td>
                    <Table.Td>{b.paymentStatus ? t.support.paymentStatuses[b.paymentStatus] : '—'}</Table.Td>
                    <Table.Td>{formatMoney(b.fare)}</Table.Td>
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
