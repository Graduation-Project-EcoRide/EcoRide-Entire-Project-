import { Button, Group, Stack, Table, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatMoney, formatWait } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { completeWithdrawal, fetchWithdrawals, financeKeys, logTransferFailed, rejectWithdrawal, type Withdrawal } from './api';
import { useRefreshFinance } from './useRefresh';

type Item = Withdrawal;
type Action = 'complete' | 'reject' | 'failed';
const payee = (item: Item): string => item.payoutName;

/** The Finance withdrawal queue (roadmap A5, step 2): complete after the CliQ transfer, reject, or log a failed transfer. */
export function WithdrawalsPage() {
  const now = useNow();
  const refresh = useRefreshFinance();
  const queue = useQuery({ queryKey: financeKeys.withdrawals, queryFn: fetchWithdrawals });
  const [target, setTarget] = useState<{ item: Item; action: Action } | null>(null);
  const x = t.finance.withdrawals;
  const items = queue.data ?? [];
  const item = target?.item;

  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      {queue.isPending ? <LoadingState /> : null}
      {queue.isError ? <ErrorState error={queue.error} onRetry={() => void queue.refetch()} /> : null}
      {queue.isSuccess ? (
        items.length === 0 ? (
          <EmptyState>{x.empty}</EmptyState>
        ) : (
          <>
            <Text size="sm" role="status">
              {x.summary(items.length)}
            </Text>
            <Table.ScrollContainer minWidth={560}>
              <Table striped aria-label={x.listLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{x.columns.user}</Table.Th>
                    <Table.Th scope="col">{x.columns.amount}</Table.Th>
                    <Table.Th scope="col">{x.columns.payout}</Table.Th>
                    <Table.Th scope="col">{x.columns.requested}</Table.Th>
                    <Table.Th scope="col">{x.columns.actions}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {items.map((row) => (
                    <Table.Tr key={row.id}>
                      <Table.Td>
                        {row.user.fullName ?? `user #${row.user.id}`}
                        <Text size="xs" c="dimmed">
                          {row.user.phone ?? ''}
                        </Text>
                      </Table.Td>
                      <Table.Td>{formatMoney(row.amount)}</Table.Td>
                      <Table.Td>
                        {payee(row)}
                        <Text size="xs" c="dimmed">
                          {x.alias(row.payoutAlias)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {formatDateTime(row.requestedAt)}
                        <Text size="xs" c="dimmed">
                          {formatWait(row.requestedAt, now)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Group gap="xs" wrap="wrap">
                          <Button size="xs" aria-label={x.completeLabel(payee(row))} onClick={() => { setTarget({ item: row, action: 'complete' }); }}>
                            {x.complete}
                          </Button>
                          <Button size="xs" color="red" variant="light" aria-label={x.rejectLabel(payee(row))} onClick={() => { setTarget({ item: row, action: 'reject' }); }}>
                            {x.reject}
                          </Button>
                          <Button size="xs" variant="default" aria-label={x.failedLabel(payee(row))} onClick={() => { setTarget({ item: row, action: 'failed' }); }}>
                            {x.failed}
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

      <ConfirmDialog
        opened={target?.action === 'complete'}
        title={x.completeTitle}
        confirmLabel={x.completeConfirm}
        onClose={() => { setTarget(null); }}
        onConfirm={async () => {
          if (!item) return;
          const result = await completeWithdrawal(item.id);
          await refresh();
          notifications.show({ color: 'teal', message: x.completedToast(result.amount ?? item.amount) });
        }}
      >
        {item ? <Text>{x.completeBody(item.amount, payee(item), item.payoutAlias)}</Text> : null}
      </ConfirmDialog>

      <ConfirmDialog
        opened={target?.action === 'reject'}
        title={x.rejectTitle}
        confirmLabel={x.rejectConfirm}
        color="red"
        reasonLabel={x.rejectReason}
        onClose={() => { setTarget(null); }}
        onConfirm={async (reason) => {
          if (!item) return;
          await rejectWithdrawal(item.id, reason);
          await refresh();
          notifications.show({ color: 'teal', message: x.rejectedToast });
        }}
      >
        {item ? <Text>{x.rejectBody(item.amount, payee(item))}</Text> : null}
      </ConfirmDialog>

      <ConfirmDialog
        opened={target?.action === 'failed'}
        title={x.failedTitle}
        confirmLabel={x.failedConfirm}
        reasonLabel={x.failedReason}
        onClose={() => { setTarget(null); }}
        onConfirm={async (reason) => {
          if (!item) return;
          await logTransferFailed(item.id, reason);
          await refresh();
          notifications.show({ color: 'teal', message: x.failedToast });
        }}
      >
        {item ? <Text>{x.failedBody(item.amount, payee(item))}</Text> : null}
      </ConfirmDialog>
    </Stack>
  );
}
