import { Badge, Button, Group, NativeSelect, Stack, Table, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { components } from '../../api/generated/schema';
import { AppModal } from '../../components/AppModal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FileViewer } from '../../components/FileViewer';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatMoney, formatWait } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { approveTopup, fetchTopups, financeKeys, rejectTopup, TOPUP_REJECT_REASONS, type TopupRejectReason } from './api';
import { useRefreshFinance } from './useRefresh';

type Topup = components['schemas']['FinanceTopup'];
const isReason = (value: string): value is TopupRejectReason => (TOPUP_REJECT_REASONS as readonly string[]).includes(value);
const userName = (topup: Topup): string => topup.user.fullName ?? `user #${topup.user.id ?? '?'}`;

/** What the server did when it approved: the debts it settled and the bookings it paid (roadmap A5, step 1). */
function approvalSummary(result: Awaited<ReturnType<typeof approveTopup>>): string {
  const x = t.finance.topups;
  const parts = [x.result(result.amount, result.userId)];
  if (result.recovered.length > 0) parts.push(x.resultRecovered(result.recovered.map((r) => x.resultRecoveredPart(r.amount ?? '—', r.driverId ?? 0, r.bookingId ?? 0)).join(', ')));
  parts.push(result.paidBookingIds.length > 0 ? x.resultPaid(result.paidBookingIds.map((id) => `#${id}`).join(', ')) : x.resultNoneDue);
  if (result.stoppedAtBookingId !== null) parts.push(x.resultStopped(result.stoppedAtBookingId));
  return parts.join(' ');
}

/** The Finance top-up queue (roadmap A5, step 1): oldest first, the 4-hour target shown in words and colour, the proof, approve and reject. */
export function TopupsPage() {
  const now = useNow();
  const refresh = useRefreshFinance();
  const queue = useQuery({ queryKey: financeKeys.topups, queryFn: fetchTopups });
  const [proof, setProof] = useState<Topup | null>(null);
  const [approving, setApproving] = useState<Topup | null>(null);
  const [rejecting, setRejecting] = useState<Topup | null>(null);
  const [reason, setReason] = useState<TopupRejectReason | ''>('');
  const x = t.finance.topups;

  const items = queue.data ?? [];
  const overdue = items.filter((item) => item.overdue).length;

  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <Text size="sm">{x.target}</Text>
      {queue.isPending ? <LoadingState /> : null}
      {queue.isError ? <ErrorState error={queue.error} onRetry={() => void queue.refetch()} /> : null}
      {queue.isSuccess ? (
        items.length === 0 ? (
          <EmptyState>{x.empty}</EmptyState>
        ) : (
          <>
            <Text size="sm" role="status">
              {x.summary(items.length, overdue)}
            </Text>
            <Table.ScrollContainer minWidth={560}>
              <Table striped aria-label={x.listLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{x.columns.user}</Table.Th>
                    <Table.Th scope="col">{x.columns.amount}</Table.Th>
                    <Table.Th scope="col">{x.columns.reference}</Table.Th>
                    <Table.Th scope="col">{x.columns.transfer}</Table.Th>
                    <Table.Th scope="col">{x.columns.waiting}</Table.Th>
                    <Table.Th scope="col">{x.columns.actions}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {items.map((item) => (
                    <Table.Tr key={item.id}>
                      <Table.Td>
                        {userName(item)}
                        <Text size="xs" c="dimmed">
                          {item.user.phone ?? ''}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {x.balance(item.user.balance ?? '—', item.user.held ?? '—')}
                        </Text>
                      </Table.Td>
                      <Table.Td>{formatMoney(item.amount)}</Table.Td>
                      <Table.Td>{item.cliqReference}</Table.Td>
                      <Table.Td>{formatDateTime(item.transferAt)}</Table.Td>
                      <Table.Td>
                        {formatWait(item.submittedAt, now)}{' '}
                        {/* the target is shown as text as well as colour (roadmap A-3.3) */}
                        <Badge color={item.overdue ? 'red' : 'gray'} variant={item.overdue ? 'filled' : 'light'}>
                          {item.overdue ? x.overdue : x.onTime}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Group gap="xs" wrap="wrap">
                          <Button size="xs" variant="default" aria-label={x.proofLabel(item.cliqReference)} onClick={() => { setProof(item); }}>
                            {x.proof}
                          </Button>
                          <Button size="xs" aria-label={x.approveLabel(item.cliqReference)} onClick={() => { setApproving(item); }}>
                            {x.approve}
                          </Button>
                          <Button
                            size="xs"
                            color="red"
                            variant="light"
                            aria-label={x.rejectLabel(item.cliqReference)}
                            onClick={() => {
                              setReason('');
                              setRejecting(item);
                            }}
                          >
                            {x.reject}
                          </Button>
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )
      ) : null}

      <AppModal opened={proof !== null} onClose={() => { setProof(null); }} title={proof ? x.proofTitle(proof.cliqReference) : ''}>
        {proof ? <FileViewer path={proof.proofUrl} name={x.proofTitle(proof.cliqReference)} /> : null}
      </AppModal>

      <ConfirmDialog
        opened={approving !== null}
        title={x.approveTitle}
        confirmLabel={x.approveConfirm}
        onClose={() => { setApproving(null); }}
        onConfirm={async () => {
          if (!approving) return;
          const result = await approveTopup(approving.id);
          await refresh();
          notifications.show({ color: 'teal', autoClose: 12_000, message: approvalSummary(result) });
        }}
      >
        {approving ? <Text>{x.approveBody(approving.amount, userName(approving))}</Text> : null}
      </ConfirmDialog>

      <ConfirmDialog
        opened={rejecting !== null}
        title={x.rejectTitle}
        confirmLabel={x.rejectConfirm}
        color="red"
        reasonLabel={reason === 'OTHER' ? x.rejectNoteOther : x.rejectNote}
        reasonRequired={reason === 'OTHER'}
        maxReason={200}
        confirmDisabled={reason === ''}
        onClose={() => { setRejecting(null); }}
        onConfirm={async (note) => {
          if (!rejecting || reason === '') return;
          await rejectTopup(rejecting.id, reason, note);
          await refresh();
          notifications.show({ color: 'teal', message: x.rejectedToast(rejecting.amount, userName(rejecting)) });
        }}
      >
        {rejecting ? (
          <Stack gap="sm">
            <Text>{x.rejectBody(rejecting.amount, userName(rejecting))}</Text>
            <NativeSelect
              label={x.rejectReason}
              required
              value={reason}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setReason(isReason(value) ? value : '');
              }}
              data={[{ value: '', label: x.rejectChoose }, ...TOPUP_REJECT_REASONS.map((code) => ({ value: code, label: x.reasons[code] }))]}
            />
          </Stack>
        ) : null}
      </ConfirmDialog>
    </Stack>
  );
}
