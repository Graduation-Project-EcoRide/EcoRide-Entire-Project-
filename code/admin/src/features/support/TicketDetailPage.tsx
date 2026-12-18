import { Alert, Badge, Button, Group, NativeSelect, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import { AppModal } from '../../components/AppModal';
import { FileViewer } from '../../components/FileViewer';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatMoney } from '../../lib/format';
import { ticketCategoryLabel } from '../../lib/labels';
import { decideCash, fetchTicket, mergeTicket, reverseCompensation, reverseNoShow, refundFare, resolveTicket, setTicketStatus, supportKeys, WORKING_STATUSES } from './api';
import { ReasonAction } from './ReasonAction';

const isWorking = (v: string): v is (typeof WORKING_STATUSES)[number] => (WORKING_STATUSES as readonly string[]).includes(v);

/** One ticket with everything Support needs to decide it, and the actions (roadmap A6, steps 1 to 3). */
export function TicketDetailPage() {
  const x = t.support.ticket;
  const id = Number(useParams()['id']);
  const detail = useQuery({ queryKey: supportKeys.ticket(id), queryFn: () => fetchTicket(id), enabled: Number.isInteger(id) && id > 0, retry: false });
  const [evidence, setEvidence] = useState(false);
  const [newStatus, setNewStatus] = useState<'open' | 'on_hold' | 'escalated' | ''>('');
  const [mergeInto, setMergeInto] = useState('');
  const [outcome, setOutcome] = useState<'paid' | 'defaulted' | ''>('');

  const back = (
    <Button component={Link} to="/support/tickets" variant="subtle" size="xs" w="fit-content">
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

  const { ticket, user, booking, ride, payments = [], chat = [], noShowEvidence } = detail.data;
  const status = ticket?.status ?? 'open';
  const working = isWorking(status);
  const bookingId = ticket?.bookingId ?? booking?.id ?? null;
  const mergeTarget = Number(mergeInto);
  const mergeValid = Number.isInteger(mergeTarget) && mergeTarget > 0 && mergeTarget !== id;
  const userName = user?.fullName ?? t.support.users.unnamed(user?.id ?? 0);
  const statusName = t.support.statuses[status];

  return (
    <Stack gap="lg">
      {back}
      <Group justify="space-between" align="flex-start">
        <Stack gap={4}>
          <Title order={1}>{x.title(id)}</Title>
          <Group gap="xs">
            <Badge variant="light" color="teal">
              {ticketCategoryLabel(ticket?.category ?? '')}
            </Badge>
            <Badge variant="light" color="gray">
              {statusName}
            </Badge>
            {ticket?.priority === 'high' ? <Badge color="red">{t.support.priorities.high}</Badge> : null}
            <Text size="sm" c="dimmed">
              {formatDateTime(ticket?.createdAt)}
            </Text>
          </Group>
        </Stack>
      </Group>

      <Paper withBorder p="md" component="section" aria-label={x.description}>
        <Title order={2} size="h4" mb="xs">
          {x.description}
        </Title>
        <Text style={{ whiteSpace: 'pre-wrap' }}>{ticket?.description}</Text>
        <Group mt="sm" gap="md">
          {user?.id ? (
            <Button component={Link} to={`/support/users/${user.id}`} variant="light" size="xs" aria-label={x.userLink(userName)}>
              {userName}
            </Button>
          ) : null}
          {user?.phone ? <Text size="sm">{user.phone}</Text> : null}
          {ticket?.rideId ? (
            <Button component={Link} to={`/support/rides/${ticket.rideId}`} variant="light" size="xs" aria-label={x.openRide(ticket.rideId)}>
              {x.ride} #{ticket.rideId}
            </Button>
          ) : null}
          {detail.data.evidenceUrl ? (
            <Button variant="default" size="xs" onClick={() => { setEvidence(true); }}>
              {x.viewEvidence}
            </Button>
          ) : (
            <Text size="sm" c="dimmed">
              {x.noEvidence}
            </Text>
          )}
        </Group>
      </Paper>

      <Paper withBorder p="md" component="section" aria-label={x.state}>
        <Title order={2} size="h4" mb="xs">
          {x.state}
        </Title>
        <Text>{statusName}</Text>
        {ticket?.resolution ? (
          <Text>
            <strong>{x.resolution}:</strong> {ticket.resolution}
          </Text>
        ) : null}
        {ticket?.mergedIntoId ? (
          <Text>
            {x.mergedInto(ticket.mergedIntoId)}{' '}
            <Link to={`/support/tickets/${ticket.mergedIntoId}`} aria-label={x.mergedIntoLink(ticket.mergedIntoId)}>
              #{ticket.mergedIntoId}
            </Link>
          </Text>
        ) : null}
        {working ? (
          <Group mt="sm" aria-label={x.actions} role="group">
            <ReasonAction
              label={x.setStatus}
              title={x.statusTitle}
              body={<Text>{x.statusBody(id)}</Text>}
              confirmLabel={x.statusConfirm}
              reasonLabel={t.support.reasonLabel}
              confirmDisabled={newStatus === '' || newStatus === status}
              onOpen={() => { setNewStatus(''); }}
              extra={
                <NativeSelect
                  label={x.statusChoose}
                  required
                  value={newStatus}
                  onChange={(e) => { setNewStatus(isWorking(e.currentTarget.value) ? e.currentTarget.value : ''); }}
                  data={[{ value: '', label: '—' }, ...WORKING_STATUSES.map((v) => ({ value: v, label: t.support.statuses[v] }))]}
                />
              }
              run={async (reason) => {
                if (newStatus === '') return '';
                await setTicketStatus(id, newStatus, reason);
                return x.updated(id, t.support.statuses[newStatus]);
              }}
            />
            <ReasonAction
              label={x.merge}
              title={x.mergeTitle}
              body={<Text>{x.mergeBody(id)}</Text>}
              confirmLabel={x.mergeConfirm}
              reasonLabel={t.support.reasonLabel}
              confirmDisabled={!mergeValid}
              onOpen={() => { setMergeInto(''); }}
              extra={<TextInput label={x.mergeInto} required inputMode="numeric" value={mergeInto} error={mergeInto !== '' && !mergeValid ? x.mergeBody(id) && x.mergeInto : null} onChange={(e) => { setMergeInto(e.currentTarget.value); }} />}
              run={async (reason) => {
                await mergeTicket(id, mergeTarget, reason);
                return x.updated(id, t.support.statuses.merged);
              }}
            />
            <ReasonAction
              label={x.resolve}
              variant="filled"
              title={x.resolveTitle}
              body={<Text>{x.resolveBody(id)}</Text>}
              confirmLabel={x.resolveConfirm}
              reasonLabel={x.resolveText}
              run={async (resolution) => {
                await resolveTicket(id, resolution);
                return x.updated(id, t.support.statuses.resolved);
              }}
            />
          </Group>
        ) : null}
      </Paper>

      {booking ? (
        <Paper withBorder p="md" component="section" aria-label={x.booking}>
          <Title order={2} size="h4" mb="xs">
            {x.booking} #{booking.id}
          </Title>
          <Text>
            {t.support.bookingStatuses[booking.status]}
            {booking.paymentStatus ? `, ${t.support.paymentStatuses[booking.paymentStatus].toLowerCase()}` : ''}
            {booking.fare ? `, fare ${formatMoney(booking.fare)}` : ''}
          </Text>
          <Text size="sm" c="dimmed">
            {booking.pickup.address} → {booking.dropoff.address}
          </Text>
          {ride ? (
            <Text size="sm" c="dimmed">
              {x.ride} #{ride.id}: {t.support.rideStatuses[ride.status]}, {formatDateTime(ride.departureAt)}
            </Text>
          ) : null}
        </Paper>
      ) : null}

      {noShowEvidence ? (
        <Paper withBorder p="md" component="section" aria-label={x.noShowEvidence}>
          <Title order={2} size="h4" mb="xs">
            {x.noShowEvidence}
          </Title>
          <Text>
            {x.arrivedAt} {formatDateTime(noShowEvidence.arrivedAt)}.
          </Text>
          <Text>{noShowEvidence.distanceM === null || noShowEvidence.distanceM === undefined ? x.distanceUnknown : x.distance(noShowEvidence.distanceM)}</Text>
        </Paper>
      ) : null}

      {bookingId !== null && booking ? (
        <Paper withBorder p="md" component="section" aria-label={x.bookingActions(bookingId)}>
          <Title order={2} size="h4">
            {x.bookingActions(bookingId)}
          </Title>
          <Text size="sm" c="dimmed" mb="sm">
            {x.bookingActionsHelp}
          </Text>
          <Group>
            {booking.paymentStatus === 'disputed' ? (
              <ReasonAction
                label={x.cash}
                title={x.cashTitle}
                body={<Text>{x.cashBody}</Text>}
                confirmLabel={x.cashConfirm}
                color="red"
                reasonLabel={t.support.reasonLabel}
                confirmDisabled={outcome === ''}
                onOpen={() => { setOutcome(''); }}
                extra={
                  <NativeSelect
                    label={x.cashOutcome}
                    required
                    value={outcome}
                    onChange={(e) => { setOutcome(e.currentTarget.value === 'paid' || e.currentTarget.value === 'defaulted' ? e.currentTarget.value : ''); }}
                    data={[{ value: '', label: x.cashChoose }, { value: 'paid', label: x.cashPaid }, { value: 'defaulted', label: x.cashDefaulted }]}
                  />
                }
                run={async (reason) => {
                  if (outcome === '') return '';
                  await decideCash(bookingId, outcome, reason);
                  return x.cashDone(outcome === 'paid' ? x.cashPaid : x.cashDefaulted);
                }}
              />
            ) : null}
            {booking.status === 'no_show' ? (
              <ReasonAction
                label={x.reverseNoShow}
                title={x.reverseNoShowTitle}
                body={<Text>{x.reverseNoShowBody}</Text>}
                confirmLabel={x.reverseNoShow}
                color="red"
                reasonLabel={t.support.reasonLabel}
                run={async (reason) => x.reversed((await reverseNoShow(bookingId, reason)).reversalIds.length)}
              />
            ) : null}
            {booking.status === 'cancelled' ? (
              <ReasonAction
                label={x.reverseCompensation}
                title={x.reverseCompensationTitle}
                body={<Text>{x.reverseCompensationBody}</Text>}
                confirmLabel={x.reverseCompensation}
                color="red"
                reasonLabel={t.support.reasonLabel}
                run={async (reason) => x.reversed((await reverseCompensation(bookingId, reason)).reversalIds.length)}
              />
            ) : null}
            {booking.status === 'completed' ? (
              <ReasonAction
                label={x.refund}
                title={x.refundTitle}
                body={<Text>{x.refundBody}</Text>}
                confirmLabel={x.refund}
                color="red"
                reasonLabel={t.support.reasonLabel}
                run={async (reason) => x.reversed((await refundFare(bookingId, reason)).reversalIds.length)}
              />
            ) : null}
          </Group>
        </Paper>
      ) : null}

      <section aria-label={x.payments}>
        <Title order={2} size="h4" mb="xs">
          {x.payments}
        </Title>
        {payments.length === 0 ? (
          <Text c="dimmed">{x.noPayments}</Text>
        ) : (
          <Table.ScrollContainer minWidth={500}>
            <Table aria-label={x.payments}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.paymentColumns.id}</Table.Th>
                  <Table.Th scope="col">{x.paymentColumns.type}</Table.Th>
                  <Table.Th scope="col">{x.paymentColumns.amount}</Table.Th>
                  <Table.Th scope="col">{x.paymentColumns.status}</Table.Th>
                  <Table.Th scope="col">{x.paymentColumns.when}</Table.Th>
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

      <section aria-label={x.chat}>
        <Title order={2} size="h4" mb="xs">
          {x.chat}
        </Title>
        {chat.length === 0 ? (
          <Text c="dimmed">{x.noChat}</Text>
        ) : (
          <Stack gap={4} component="ul" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {chat.map((m) => (
              <li key={m.id}>
                <Text size="sm">
                  <strong>#{m.senderId}</strong> ({formatDateTime(m.sentAt)}): {m.body}
                </Text>
              </li>
            ))}
          </Stack>
        )}
      </section>

      <AppModal opened={evidence} onClose={() => { setEvidence(false); }} title={x.evidenceTitle}>
        {evidence && detail.data.evidenceUrl ? <FileViewer path={detail.data.evidenceUrl} name={x.evidenceTitle} /> : null}
      </AppModal>
    </Stack>
  );
}
