import { Alert, Stack, Text, Title } from '@mantine/core';
import { t } from '../i18n/en';

/** A page whose phase of the roadmap has not been built yet. */
export function PlaceholderPage({ title, phase }: { title: string; phase: string }) {
  return (
    <Stack gap="md">
      <Title order={1}>{title}</Title>
      <Alert color="gray" variant="light">
        <Text size="sm">{t.pages.comingIn(phase)}</Text>
      </Alert>
    </Stack>
  );
}
