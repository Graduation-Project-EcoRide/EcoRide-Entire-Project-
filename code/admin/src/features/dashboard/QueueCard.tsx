import { Button, Card, Group, Loader, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n/en';
import { formatDateTime, formatWait } from '../../lib/format';

export interface QueueCardProps {
  id: string;
  title: string;
  /** How many are waiting; undefined while the counts load or when they could not be loaded. */
  waiting: number | undefined;
  countsLoading: boolean;
  overdue?: number;
  /** The label before the date of the oldest waiting item. */
  oldestLabel: string;
  /** When the oldest waiting item arrived; null when the queue is empty; undefined while it loads. */
  oldestAt: string | null | undefined;
  oldestFailed: boolean;
  now: Date;
  href: string;
  openLabel: string;
  /** A rule of the queue worth showing (the 4-hour target of the top-ups). */
  note?: string;
  children?: ReactNode;
}

/** One queue of the admin's role: how many are waiting, how long the oldest has waited, and the way to it (roadmap A3, step 5). */
export function QueueCard({ id, title, waiting, countsLoading, overdue = 0, oldestLabel, oldestAt, oldestFailed, now, href, openLabel, note, children }: QueueCardProps) {
  const empty = waiting === 0;
  return (
    <Card component="section" withBorder radius="md" padding="lg" aria-labelledby={id}>
      <Title order={2} size="h4" id={id}>
        {title}
      </Title>
      <Group align="baseline" gap="sm" mt="xs" mih={48}>
        {countsLoading ? (
          <Loader size="sm" aria-label={t.states.loading} />
        ) : (
          <Text fz={40} fw={700} lh={1} aria-label={waiting === undefined ? undefined : t.home.waiting(waiting)}>
            {waiting ?? '—'}
          </Text>
        )}
        {overdue > 0 ? (
          <Text c="red.7" fw={600}>
            {t.home.overdue(overdue)}
          </Text>
        ) : null}
      </Group>
      <Text size="sm" c="dimmed" mt="xs">
        {empty ? t.home.nothingWaiting : oldestFailed ? '—' : oldestAt === undefined || oldestAt === null ? '' : `${oldestLabel} ${t.home.since(formatDateTime(oldestAt), formatWait(oldestAt, now))}`}
      </Text>
      {note !== undefined ? (
        <Text size="sm" c="dimmed" mt={4}>
          {note}
        </Text>
      ) : null}
      {children}
      <Button component={Link} to={href} variant="light" mt="md">
        {openLabel}
      </Button>
    </Card>
  );
}
