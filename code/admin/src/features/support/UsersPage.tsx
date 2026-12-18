import { Button, Group, NativeSelect, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDate, formatMoney } from '../../lib/format';
import { fetchUsers, supportKeys, USER_STATUSES, type UserFilters, type UserStatus } from './api';

const isStatus = (v: string): v is UserStatus => (USER_STATUSES as readonly string[]).includes(v);

/** The user list (roadmap A6, step 4): search by name or phone, filter by status and role. */
export function UsersPage() {
  const x = t.support.users;
  const [draft, setDraft] = useState({ q: '', status: '', kind: '' });
  const [filters, setFilters] = useState<UserFilters>({});
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: supportKeys.users(filters, page), queryFn: () => fetchUsers(filters, page), placeholderData: keepPreviousData });
  const rows = list.data?.data ?? [];

  const apply = (event: SyntheticEvent) => {
    event.preventDefault();
    const next: UserFilters = {};
    if (draft.q.trim() !== '') next.q = draft.q.trim();
    if (isStatus(draft.status)) next.status = draft.status;
    if (draft.kind === 'driver') next.isDriver = true;
    if (draft.kind === 'passenger') next.isDriver = false;
    setFilters(next);
    setPage(1);
  };

  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <form onSubmit={apply} aria-label={x.title}>
        <Group align="flex-end">
          <TextInput label={x.search} value={draft.q} onChange={(e) => { setDraft({ ...draft, q: e.currentTarget.value }); }} w={260} />
          <NativeSelect label={x.status} value={draft.status} onChange={(e) => { setDraft({ ...draft, status: e.currentTarget.value }); }} data={[{ value: '', label: t.support.any }, ...USER_STATUSES.map((v) => ({ value: v, label: t.support.userStatuses[v] }))]} />
          <NativeSelect label={x.kind} value={draft.kind} onChange={(e) => { setDraft({ ...draft, kind: e.currentTarget.value }); }} data={[{ value: '', label: x.kindAny }, { value: 'driver', label: x.kindDriver }, { value: 'passenger', label: x.kindPassenger }]} />
          <Button type="submit">{x.apply}</Button>
          <Button
            variant="subtle"
            onClick={() => {
              setDraft({ q: '', status: '', kind: '' });
              setFilters({});
              setPage(1);
            }}
          >
            {x.clear}
          </Button>
        </Group>
      </form>
      {list.isPending ? <LoadingState /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isSuccess ? (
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
                    <Table.Th scope="col">{x.columns.name}</Table.Th>
                    <Table.Th scope="col">{x.columns.status}</Table.Th>
                    <Table.Th scope="col">{x.columns.role}</Table.Th>
                    <Table.Th scope="col">{x.columns.balance}</Table.Th>
                    <Table.Th scope="col">{x.columns.joined}</Table.Th>
                    <Table.Th scope="col">{x.columns.open}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((row) => {
                    const id = row.id ?? 0;
                    const name = row.fullName ?? x.unnamed(id);
                    return (
                      <Table.Tr key={id}>
                        <Table.Td>
                          {name}
                          <Text size="xs" c="dimmed">
                            #{id} {row.phone ?? ''}
                          </Text>
                        </Table.Td>
                        <Table.Td>{row.status ? t.support.userStatuses[row.status] : '—'}</Table.Td>
                        <Table.Td>
                          {row.isDriver ? x.driver : x.passenger}
                          {row.driverStatus ? (
                            <Text size="xs" c="dimmed">
                              {x.driverStatuses[row.driverStatus]}
                            </Text>
                          ) : null}
                        </Table.Td>
                        <Table.Td>{formatMoney(row.balance)}</Table.Td>
                        <Table.Td>{formatDate(row.createdAt)}</Table.Td>
                        <Table.Td>
                          <Button component={Link} to={`/support/users/${id}`} size="xs" variant="light" aria-label={x.open(name)}>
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
      {list.isSuccess && (page > 1 || list.data.meta.hasMore) ? (
        <Group>
          <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); }}>
            {t.support.previous}
          </Button>
          <Text size="sm">{t.support.page(page)}</Text>
          <Button variant="default" size="xs" disabled={!list.data.meta.hasMore} onClick={() => { setPage((p) => p + 1); }}>
            {t.support.next}
          </Button>
        </Group>
      ) : null}
    </Stack>
  );
}
