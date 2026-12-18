import { Alert, Button, Card, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { queryKeys } from '../../api/queryKeys';
import { modulePath, modulesFor, type AdminRole, type ModuleId } from '../../app/modules';
import { useCurrentAdmin } from '../../app/useCurrentAdmin';
import { ErrorState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { useNow } from '../../lib/useNow';
import { fetchNextTicket, fetchOldestTopup, fetchOldestVerificationItem, fetchOldestWithdrawal } from './api';
import { QueueCard } from './QueueCard';
import { useCounts } from './useCounts';

// The "oldest waiting" of each queue lives under the queue's own query root, so the same realtime event that refreshes a queue refreshes it.
const oldestKey = (root: readonly string[]) => [...root, 'oldest'] as const;

function FinanceCards() {
  const counts = useCounts();
  const now = useNow();
  const topup = useQuery({ queryKey: oldestKey(queryKeys.topups), queryFn: fetchOldestTopup });
  const withdrawal = useQuery({ queryKey: oldestKey(queryKeys.withdrawals), queryFn: fetchOldestWithdrawal });
  const overdue = counts.data?.overdueTopups ?? 0;
  return (
    <>
      {/* the 4-hour target of FR03: what is late comes first */}
      {overdue > 0 ? (
        <Alert color="red" variant="light" title={t.home.overdue(overdue)}>
          {t.home.topupsOverdueAlert(overdue)}
        </Alert>
      ) : null}
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <QueueCard
          id="card-topups"
          title={t.home.topupsTitle}
          waiting={counts.data?.pendingTopups}
          countsLoading={counts.isPending}
          overdue={overdue}
          oldestLabel={t.home.oldest}
          oldestAt={topup.data === undefined ? undefined : (topup.data?.submittedAt ?? null)}
          oldestFailed={topup.isError}
          now={now}
          href={modulePath('topups')}
          openLabel={t.home.openQueue(t.nav.topups)}
          note={t.home.topupsTarget}
        />
        <QueueCard
          id="card-withdrawals"
          title={t.home.withdrawalsTitle}
          waiting={counts.data?.pendingWithdrawals}
          countsLoading={counts.isPending}
          oldestLabel={t.home.oldest}
          oldestAt={withdrawal.data === undefined ? undefined : (withdrawal.data?.requestedAt ?? null)}
          oldestFailed={withdrawal.isError}
          now={now}
          href={modulePath('withdrawals')}
          openLabel={t.home.openQueue(t.nav.withdrawals)}
        />
      </SimpleGrid>
    </>
  );
}

function VerificationCards() {
  const counts = useCounts();
  const now = useNow();
  const item = useQuery({ queryKey: oldestKey(queryKeys.verification), queryFn: fetchOldestVerificationItem });
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }}>
      <QueueCard
        id="card-verification"
        title={t.home.verificationTitle}
        waiting={counts.data?.pendingVerificationItems}
        countsLoading={counts.isPending}
        oldestLabel={t.home.oldest}
        oldestAt={item.data === undefined ? undefined : (item.data?.submittedAt ?? null)}
        oldestFailed={item.isError}
        now={now}
        href={modulePath('verification')}
        openLabel={t.home.openQueue(t.nav.verification)}
        note={t.home.verificationText}
      />
    </SimpleGrid>
  );
}

function SupportCards() {
  const counts = useCounts();
  const now = useNow();
  const ticket = useQuery({ queryKey: oldestKey(queryKeys.tickets), queryFn: fetchNextTicket });
  const disputes = counts.data?.openDisputes ?? 0;
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }}>
      <QueueCard
        id="card-tickets"
        title={t.home.ticketsTitle}
        waiting={counts.data?.openTickets}
        countsLoading={counts.isPending}
        oldestLabel={t.home.nextTicket}
        oldestAt={ticket.data === undefined ? undefined : (ticket.data?.createdAt ?? null)}
        oldestFailed={ticket.isError}
        now={now}
        href={modulePath('tickets')}
        openLabel={t.home.openQueue(t.nav.tickets)}
        {...(disputes > 0 ? { note: t.home.disputes(disputes) } : {})}
      />
    </SimpleGrid>
  );
}

/** The Super Admin has no queue to work through: the cards are shortcuts to the modules. */
function ShortcutCards() {
  const shortcuts: Partial<Record<ModuleId, string>> = {
    admins: t.home.shortcut.admins,
    settings: t.home.shortcut.settings,
    broadcasts: t.home.shortcut.broadcasts,
    auditLog: t.home.shortcut.auditLog,
    reports: t.home.shortcut.reports,
  };
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }}>
      {modulesFor('super_admin').map((module) => (
        <Card key={module.id} component="section" withBorder radius="md" padding="lg" aria-labelledby={`card-${module.id}`}>
          <Title order={2} size="h4" id={`card-${module.id}`}>
            {module.label}
          </Title>
          <Text size="sm" c="dimmed" mt="xs">
            {shortcuts[module.id]}
          </Text>
          <Button component={Link} to={module.path} variant="light" mt="md">
            {t.home.openQueue(module.label)}
          </Button>
        </Card>
      ))}
    </SimpleGrid>
  );
}

const CARDS: Record<AdminRole, () => React.JSX.Element> = {
  finance: FinanceCards,
  verification: VerificationCards,
  support: SupportCards,
  super_admin: ShortcutCards,
};

/** The home page of every role: what is waiting for it (roadmap A3, step 5). */
export function HomePage() {
  const admin = useCurrentAdmin();
  const counts = useCounts();
  if (!admin) return null;
  const Cards = CARDS[admin.role];
  return (
    <Stack gap="lg">
      <div>
        <Title order={1}>{t.nav.home}</Title>
        <Text c="dimmed">{t.home.welcome(admin.fullName)}</Text>
      </div>
      {counts.isError ? <ErrorState error={counts.error} onRetry={() => void counts.refetch()} /> : null}
      <Cards />
    </Stack>
  );
}
