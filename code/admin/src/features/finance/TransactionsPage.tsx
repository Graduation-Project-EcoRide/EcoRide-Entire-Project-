import { Badge, Button, Group, NativeSelect, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatMoney, jordanDayStart, nextDay } from '../../lib/format';
import { fetchTransactions, financeKeys, reverseTransaction, TRANSACTION_STATUSES, TRANSACTION_TYPES, type TransactionFilters, type TransactionStatus, type TransactionType } from './api';
import { PayoutDialog } from './PayoutDialog';
import { useRefreshFinance } from './useRefresh';

const isType = (value: string): value is TransactionType => (TRANSACTION_TYPES as readonly string[]).includes(value);
const isStatus = (value: string): value is TransactionStatus => (TRANSACTION_STATUSES as readonly string[]).includes(value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

interface Draft {
  userId: string;
  type: string;
  status: string;
  from: string;
  to: string;
}
const EMPTY: Draft = { userId: '', type: '', status: '', from: '', to: '' };

/** The text boxes of the filter form -> the query the server takes. A Jordan date becomes the UTC time its day starts (the end is excluded). */
function toFilters(draft: Draft): TransactionFilters | string {
  const filters: TransactionFilters = {};
  if (draft.userId.trim() !== '') {
    const id = Number(draft.userId);
    if (!Number.isInteger(id) || id < 1) return `${t.finance.transactions.userId}: ${t.finance.transactions.badUserId}`;
    filters.userId = id;
  }
  if (isType(draft.type)) filters.type = draft.type;
  if (isStatus(draft.status)) filters.status = draft.status;
  if (draft.from !== '') {
    if (!DATE.test(draft.from)) return t.finance.transactions.badDate;
    filters.from = jordanDayStart(draft.from);
  }
  if (draft.to !== '') {
    if (!DATE.test(draft.to)) return t.finance.transactions.badDate;
    filters.to = jordanDayStart(nextDay(draft.to)); // "to" is a day that is included, the server excludes its end
  }
  return filters;
}

/** The ledger (roadmap A5, step 3): filters, reversals, and the payout of a banned user (step 4). */
export function TransactionsPage() {
  const x = t.finance.transactions;
  const refresh = useRefreshFinance();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [filters, setFilters] = useState<TransactionFilters>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [reversing, setReversing] = useState<number | null>(null);
  const [payingOut, setPayingOut] = useState(false);

  const ledger = useQuery({ queryKey: financeKeys.transactions(filters, page), queryFn: () => fetchTransactions(filters, page), placeholderData: keepPreviousData });
  const rows = ledger.data?.data ?? [];
  const reversedHere = new Set(rows.flatMap((row) => (row.reversesId === null || row.reversesId === undefined ? [] : [row.reversesId])));
  const target = rows.find((row) => row.id === reversing);

  const apply = (event: SyntheticEvent) => {
    event.preventDefault();
    const next = toFilters(draft);
    if (typeof next === 'string') {
      setFormError(next);
      return;
    }
    setFormError(null);
    setPage(1);
    setFilters(next);
  };
  const set = (key: keyof Draft) => (value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <Stack gap={4}>
          <Title order={1}>{x.title}</Title>
          <Text c="dimmed">{x.intro}</Text>
        </Stack>
        <Button variant="default" onClick={() => { setPayingOut(true); }}>
          {x.payout.open}
        </Button>
      </Group>

      <form onSubmit={apply} aria-label={x.filters}>
        <Group align="flex-end" gap="sm">
          <TextInput label={x.userId} value={draft.userId} inputMode="numeric" w={130} onChange={(e) => { set('userId')(e.currentTarget.value); }} />
          <NativeSelect label={x.type} value={draft.type} onChange={(e) => { set('type')(e.currentTarget.value); }} data={[{ value: '', label: x.any }, ...TRANSACTION_TYPES.map((v) => ({ value: v, label: x.types[v] }))]} />
          <NativeSelect label={x.status} value={draft.status} onChange={(e) => { set('status')(e.currentTarget.value); }} data={[{ value: '', label: x.any }, ...TRANSACTION_STATUSES.map((v) => ({ value: v, label: x.statuses[v] }))]} />
          <TextInput label={x.from} type="date" value={draft.from} onChange={(e) => { set('from')(e.currentTarget.value); }} />
          <TextInput label={x.to} type="date" value={draft.to} onChange={(e) => { set('to')(e.currentTarget.value); }} />
          <Button type="submit">{x.apply}</Button>
          <Button
            variant="subtle"
            onClick={() => {
              setDraft(EMPTY);
              setFilters({});
              setFormError(null);
              setPage(1);
            }}
          >
            {x.clear}
          </Button>
        </Group>
        {formError !== null ? (
          <Text role="alert" c="red" size="sm" mt="xs">
            {formError}
          </Text>
        ) : null}
      </form>

      {ledger.isPending ? <LoadingState /> : null}
      {ledger.isError ? <ErrorState error={ledger.error} onRetry={() => void ledger.refetch()} /> : null}
      {ledger.isSuccess ? (
        rows.length === 0 ? (
          <EmptyState>{x.empty}</EmptyState>
        ) : (
          <>
            <Text size="sm" role="status">
              {x.summary(rows.length)}
            </Text>
            <Table.ScrollContainer minWidth={560}>
              <Table striped aria-label={x.listLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{x.columns.id}</Table.Th>
                    <Table.Th scope="col">{x.columns.when}</Table.Th>
                    <Table.Th scope="col">{x.columns.user}</Table.Th>
                    <Table.Th scope="col">{x.columns.type}</Table.Th>
                    <Table.Th scope="col">{x.columns.amount}</Table.Th>
                    <Table.Th scope="col">{x.columns.status}</Table.Th>
                    <Table.Th scope="col">{x.columns.reference}</Table.Th>
                    <Table.Th scope="col">{x.columns.actions}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((row) => {
                    const canReverse = row.status === 'completed' && row.type !== 'reversal' && !reversedHere.has(row.id);
                    return (
                      <Table.Tr key={row.id}>
                        <Table.Td>{row.id}</Table.Td>
                        <Table.Td>{formatDateTime(row.createdAt)}</Table.Td>
                        <Table.Td>
                          {row.user?.fullName ?? `user #${row.user?.id ?? '?'}`}
                          <Text size="xs" c="dimmed">
                            #{row.user?.id ?? '?'} {row.user?.phone ?? ''}
                          </Text>
                        </Table.Td>
                        <Table.Td>{x.types[row.type]}</Table.Td>
                        <Table.Td>{formatMoney(row.amount)}</Table.Td>
                        <Table.Td>{x.statuses[row.status]}</Table.Td>
                        <Table.Td>
                          {row.cliqReference ?? ''}
                          {row.reversesId !== null && row.reversesId !== undefined ? <Text size="xs">{x.reverses(row.reversesId)}</Text> : null}
                          {row.note ? (
                            <Text size="xs" c="dimmed">
                              {row.note}
                            </Text>
                          ) : null}
                        </Table.Td>
                        <Table.Td>
                          {canReverse ? (
                            <Button size="xs" color="red" variant="light" aria-label={x.reverseLabel(row.id)} onClick={() => { setReversing(row.id); }}>
                              {x.reverse}
                            </Button>
                          ) : reversedHere.has(row.id) ? (
                            <Badge variant="light" color="gray">
                              {x.reversed}
                            </Badge>
                          ) : null}
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )
      ) : null}
      {ledger.isSuccess && (page > 1 || ledger.data.meta.hasMore) ? (
        <Group>
          <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); }}>
            {x.previous}
          </Button>
          <Text size="sm">{x.page(page)}</Text>
          <Button variant="default" size="xs" disabled={!ledger.data.meta.hasMore} onClick={() => { setPage((p) => p + 1); }}>
            {x.next}
          </Button>
        </Group>
      ) : null}

      <ConfirmDialog
        opened={reversing !== null}
        title={x.reverseTitle}
        confirmLabel={x.reverseConfirm}
        color="red"
        reasonLabel={x.reverseReason}
        onClose={() => { setReversing(null); }}
        onConfirm={async (reason) => {
          if (reversing === null) return;
          const result = await reverseTransaction(reversing, reason);
          await refresh();
          notifications.show({ color: 'teal', message: x.reversedToast(result.reversalId) });
        }}
      >
        {target ? <Text>{x.reverseBody(target.id, x.types[target.type].toLowerCase(), target.amount, target.user?.fullName ?? `user #${target.user?.id ?? '?'}`)}</Text> : null}
      </ConfirmDialog>

      <PayoutDialog opened={payingOut} onClose={() => { setPayingOut(false); }} />
    </Stack>
  );
}
