import { Button, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router-dom';
import { t } from '../i18n/en';

/** Shown when a page of another role is opened. The server would refuse the calls anyway (roadmap A-2.2). */
export function NoAccessPage() {
  return (
    <Stack gap="md" align="flex-start">
      <Title order={1}>{t.pages.noAccessTitle}</Title>
      <Text c="dimmed">{t.pages.noAccessText}</Text>
      <Button component={Link} to="/" variant="light">
        {t.pages.backHome}
      </Button>
    </Stack>
  );
}
