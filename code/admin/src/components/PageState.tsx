import { Alert, Button, Center, Group, Loader, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { errorText } from '../api/errors';
import { t } from '../i18n/en';

/** The three states of a screen that is not showing its data (roadmap A-2.6): loading, empty and error with Retry. */
export function LoadingState({ label = t.states.loading }: { label?: string }) {
  return (
    <Center py="xl" role="status" aria-live="polite">
      <Group gap="sm">
        <Loader size="sm" aria-hidden />
        <Text c="dimmed">{label}</Text>
      </Group>
    </Center>
  );
}

export function EmptyState({ children = t.states.empty }: { children?: ReactNode }) {
  return (
    <Center py="xl">
      <Text c="dimmed">{children}</Text>
    </Center>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Alert color="red" title={t.states.errorTitle} role="alert">
      <Stack gap="sm" align="flex-start">
        <Text size="sm">{errorText(error)}</Text>
        <Button variant="light" color="red" size="xs" onClick={onRetry}>
          {t.states.retry}
        </Button>
      </Stack>
    </Alert>
  );
}
