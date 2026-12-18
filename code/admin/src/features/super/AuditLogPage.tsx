import { Button, Group, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, jordanDayStart, nextDay } from '../../lib/format';
import { fetchAudit, superKeys, type AuditFilters } from './api';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const WHOLE = /^[1-9]\d{0,9}$/;

/** The audit log (roadmap A7, step 4): newest first, filters by action, admin, target and Jordan dates. */
export function AuditLogPage() {
  const x = t.super.audit;
  const empty = { action: '', adminId: '', targetType: '', targetId: '', from: '', to: '' };
  const [draft, setDraft] = useState(empty);
  const [errors, setErrors] = useState<{ adminId?: string; targetId?: string }>({});
  const [filters, setFilters] = useState<AuditFilters>({});
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: superKeys.audit(filters, page), queryFn: () => fetchAudit(filters, page), placeholderData: keepPreviousData });
  const rows = list.data?.data ?? [];

  const apply = (event: SyntheticEvent) => {
    event.preventDefault();
    const next: AuditFilters = {};
    const bad: typeof errors = {};
    if (draft.action.trim() !== '') next.action = draft.action.trim();
    if (draft.targetType.trim() !== '') next.targetType = draft.targetType.trim();
    if (draft.adminId.trim() !== '') {
      if (WHOLE.test(draft.adminId.trim())) next.adminId = Number(draft.adminId);
      else bad.adminId = x.numberInvalid;
    }
    if (draft.targetId.trim() !== '') {
      if (WHOLE.test(draft.targetId.trim())) next.targetId = Number(draft.targetId);
      else bad.targetId = x.numberInvalid;
    }
    if (DAY.test(draft.from)) next.from = jordanDayStart(draft.from);
    if (DAY.test(draft.to)) next.to = jordanDayStart(nextDay(draft.to));
    setErrors(bad);
    if (Object.keys(bad).length > 0) return;
    setFilters(next);
    setPage(1);
  };

  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <form onSubmit={apply} noValidate aria-label={x.title}>
        <Group align="flex-start">
          <TextInput label={x.filterAction} value={draft.action} onChange={(e) => { setDraft({ ...draft, action: e.currentTarget.value }); }} w={170} />
          <TextInput label={x.filterAdmin} inputMode="numeric" value={draft.adminId} error={errors.adminId ?? null} onChange={(e) => { setDraft({ ...draft, adminId: e.currentTarget.value }); }} w={130} />
          <TextInput label={x.filterTargetType} value={draft.targetType} onChange={(e) => { setDraft({ ...draft, targetType: e.currentTarget.value }); }} w={150} />
          <TextInput label={x.filterTargetId} inputMode="numeric" value={draft.targetId} error={errors.targetId ?? null} onChange={(e) => { setDraft({ ...draft, targetId: e.currentTarget.value }); }} w={130} />
          <TextInput label={x.filterFrom} type="date" value={draft.from} onChange={(e) => { setDraft({ ...draft, from: e.currentTarget.value }); }} />
          <TextInput label={x.filterTo} type="date" value={draft.to} onChange={(e) => { setDraft({ ...draft, to: e.currentTarget.value }); }} />
        </Group>
        <Group mt="sm">
          <Button type="submit">{x.apply}</Button>
          <Button
            variant="subtle"
            onClick={() => {
              setDraft(empty);
              setErrors({});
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
            <Table.ScrollContainer minWidth={640}>
              <Table striped aria-label={x.listLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{x.columns.when}</Table.Th>
                    <Table.Th scope="col">{x.columns.admin}</Table.Th>
                    <Table.Th scope="col">{x.columns.action}</Table.Th>
                    <Table.Th scope="col">{x.columns.target}</Table.Th>
                    <Table.Th scope="col">{x.columns.reason}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((row) => (
                    <Table.Tr key={row.id}>
                      <Table.Td>{formatDateTime(row.createdAt)}</Table.Td>
                      <Table.Td>{row.adminUsername}</Table.Td>
                      <Table.Td>{row.action}</Table.Td>
                      <Table.Td>{x.target(row.targetType ?? '', row.targetId)}</Table.Td>
                      <Table.Td style={{ overflowWrap: 'anywhere' }}>{row.reason ?? '—'}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )
      ) : null}
      {list.isSuccess && (page > 1 || list.data.meta.hasMore) ? (
        <Group>
          <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); }}>
            {t.super.previous}
          </Button>
          <Text size="sm">{t.super.page(page)}</Text>
          <Button variant="default" size="xs" disabled={!list.data.meta.hasMore} onClick={() => { setPage((p) => p + 1); }}>
            {t.super.next}
          </Button>
        </Group>
      ) : null}
    </Stack>
  );
}
