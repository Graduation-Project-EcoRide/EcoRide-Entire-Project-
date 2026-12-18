import { Badge, Button, Group, NativeSelect, Stack, Table, Text, Title } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pager } from '../../components/Pager';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime } from '../../lib/format';
import { ticketCategoryLabel } from '../../lib/labels';
import { useNow } from '../../lib/useNow';
import { fetchTickets, supportKeys, TICKET_CATEGORIES, TICKET_STATUSES, type TicketCategory, type TicketFilters, type TicketStatus } from './api';

const isStatus = (v: string): v is TicketStatus => (TICKET_STATUSES as readonly string[]).includes(v);
const isCategory = (v: string): v is TicketCategory => (TICKET_CATEGORIES as readonly string[]).includes(v);

const statusLabel = (status: string | undefined): string => (status !== undefined && isStatus(status) ? t.support.statuses[status] : (status ?? '—'));

/** The Support queue (roadmap A6, step 1): high priority first, then oldest; filters by status, category and priority. */
export function TicketsPage() {
  const x = t.support.tickets;
  const [filters, setFilters] = useState<TicketFilters>({});
  const [page, setPage] = useState(1);
  const queue = useQuery({ queryKey: supportKeys.tickets(filters, page), queryFn: () => fetchTickets(filters, page), placeholderData: keepPreviousData });
  const rows = queue.data?.data ?? [];
  const now = useNow();
  const late = (decideBy: string | null | undefined, status: string | undefined): boolean =>
    decideBy !== null && decideBy !== undefined && status !== 'resolved' && status !== 'merged' && Date.parse(decideBy) < now.getTime();

  const change = (patch: TicketFilters, drop: keyof TicketFilters) => {
    const next: TicketFilters = { ...filters, ...patch };
    if (patch[drop] === undefined) Reflect.deleteProperty(next, drop);
    setFilters(next);
    setPage(1);
  };

  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <Group align="flex-end">
        <NativeSelect
          label={x.filterStatus}
          value={filters.status ?? ''}
          onChange={(e) => { change({ ...(isStatus(e.currentTarget.value) ? { status: e.currentTarget.value } : {}) }, 'status'); }}
          data={[{ value: '', label: t.support.any }, ...TICKET_STATUSES.map((v) => ({ value: v, label: t.support.statuses[v] }))]}
        />
        <NativeSelect
          label={x.filterCategory}
          value={filters.category ?? ''}
          onChange={(e) => { change({ ...(isCategory(e.currentTarget.value) ? { category: e.currentTarget.value } : {}) }, 'category'); }}
          data={[{ value: '', label: t.support.any }, ...TICKET_CATEGORIES.map((v) => ({ value: v, label: ticketCategoryLabel(v) }))]}
        />
        <NativeSelect
          label={x.filterPriority}
          value={filters.priority ?? ''}
          onChange={(e) => { change({ ...(e.currentTarget.value === 'high' || e.currentTarget.value === 'normal' ? { priority: e.currentTarget.value } : {}) }, 'priority'); }}
          data={[{ value: '', label: t.support.any }, { value: 'high', label: t.support.priorities.high }, { value: 'normal', label: t.support.priorities.normal }]}
        />
      </Group>
      {queue.isPending ? <LoadingState /> : null}
      {queue.isError ? <ErrorState error={queue.error} onRetry={() => void queue.refetch()} /> : null}
      {queue.isSuccess ? (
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
                    <Table.Th scope="col">{x.columns.category}</Table.Th>
                    <Table.Th scope="col">{x.columns.user}</Table.Th>
                    <Table.Th scope="col">{x.columns.status}</Table.Th>
                    <Table.Th scope="col">{x.columns.created}</Table.Th>
                    <Table.Th scope="col">{x.columns.open}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((row) => {
                    const id = row.id ?? 0;
                    return (
                      <Table.Tr key={id}>
                        <Table.Td>{id}</Table.Td>
                        <Table.Td>
                          {ticketCategoryLabel(row.category ?? '')}
                          {row.priority === 'high' ? (
                            <>
                              {' '}
                              <Badge color="red" variant="filled">
                                {t.support.priorities.high}
                              </Badge>
                            </>
                          ) : null}
                        </Table.Td>
                        <Table.Td>
                          {row.user?.fullName ?? t.support.users.unnamed(row.user?.id ?? 0)}
                          <Text size="xs" c="dimmed">
                            {row.user?.phone ?? ''}
                          </Text>
                        </Table.Td>
                        <Table.Td>{statusLabel(row.status)}</Table.Td>
                        <Table.Td>
                          {formatDateTime(row.createdAt)}
                          {row.decideBy ? (
                            <Text size="xs" c="dimmed">
                              {x.decideBy(formatDateTime(row.decideBy))}{' '}
                              {/* the deadline is shown in words as well as colour (roadmap A-3.3) */}
                              {late(row.decideBy, row.status) ? (
                                <Badge component="span" color="red" size="xs">
                                  {x.overdue}
                                </Badge>
                              ) : null}
                            </Text>
                          ) : null}
                        </Table.Td>
                        <Table.Td>
                          <Button component={Link} to={`/support/tickets/${id}`} size="xs" variant="light" aria-label={x.open(id)}>
                            {x.columns.open}
                          </Button>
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
      {queue.isSuccess ? <Pager page={page} hasMore={queue.data.meta.hasMore} onPage={setPage} /> : null}
    </Stack>
  );
}
