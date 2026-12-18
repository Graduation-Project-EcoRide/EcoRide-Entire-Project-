import { Button, Group, NativeSelect, Stack, Table, Text, Title } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDateTime, formatWait } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { fetchQueue, verificationKeys } from './api';

const KINDS = ['application', 'renewal', 'vehicle_change'] as const;
type Kind = (typeof KINDS)[number];
const isKind = (value: string): value is Kind => (KINDS as readonly string[]).includes(value);

/** The Verification queue (roadmap A4, step 1): oldest first, with a filter by kind. */
export function VerificationPage() {
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<Kind | ''>('');
  const now = useNow();
  const queue = useQuery({ queryKey: verificationKeys.list(page), queryFn: () => fetchQueue(page), placeholderData: keepPreviousData });

  const items = queue.data?.data ?? [];
  const shown = kind === '' ? items : items.filter((item) => item.kind === kind);

  return (
    <Stack gap="md">
      <Title order={1}>{t.verification.title}</Title>
      <Text c="dimmed">{t.verification.intro}</Text>
      <NativeSelect
        label={t.verification.filterLabel}
        value={kind}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setKind(isKind(value) ? value : '');
        }}
        data={[{ value: '', label: t.verification.filterAll }, ...KINDS.map((k) => ({ value: k, label: t.verification.kinds[k] }))]}
        w={260}
      />
      {queue.isPending ? <LoadingState /> : null}
      {queue.isError ? <ErrorState error={queue.error} onRetry={() => void queue.refetch()} /> : null}
      {queue.isSuccess ? (
        shown.length === 0 ? (
          <EmptyState>{items.length === 0 ? t.verification.empty : t.verification.emptyKind}</EmptyState>
        ) : (
          <>
            <Text size="sm" role="status">
              {t.verification.summary(shown.length, kind)}
            </Text>
            <Table.ScrollContainer minWidth={700}>
              <Table striped aria-label={t.verification.listLabel}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{t.verification.columns.driver}</Table.Th>
                    <Table.Th scope="col">{t.verification.columns.kind}</Table.Th>
                    <Table.Th scope="col">{t.verification.columns.submitted}</Table.Th>
                    <Table.Th scope="col">{t.verification.columns.waiting}</Table.Th>
                    <Table.Th scope="col">{t.verification.columns.open}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {shown.map((item) => {
                    const name = item.driver.fullName ?? `#${item.driverId}`;
                    return (
                      <Table.Tr key={item.driverId}>
                        <Table.Td>
                          {name}
                          <Text size="xs" c="dimmed">
                            {item.driver.phone ?? ''}
                          </Text>
                        </Table.Td>
                        <Table.Td>{t.verification.kinds[item.kind]}</Table.Td>
                        <Table.Td>{formatDateTime(item.submittedAt)}</Table.Td>
                        <Table.Td>{formatWait(item.submittedAt, now)}</Table.Td>
                        <Table.Td>
                          <Button component={Link} to={`/verification/${item.driverId}`} size="xs" variant="light" aria-label={t.verification.open(name)}>
                            {t.verification.columns.open}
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
      {queue.isSuccess && (page > 1 || queue.data.meta.hasMore) ? (
        <Group>
          <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); }}>
            {t.verification.previous}
          </Button>
          <Text size="sm">{t.verification.page(page)}</Text>
          <Button variant="default" size="xs" disabled={!queue.data.meta.hasMore} onClick={() => { setPage((p) => p + 1); }}>
            {t.verification.next}
          </Button>
        </Group>
      ) : null}
    </Stack>
  );
}
