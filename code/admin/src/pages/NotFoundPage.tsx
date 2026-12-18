import { Button, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router-dom';
import { t } from '../i18n/en';

export function NotFoundPage() {
  return (
    <Stack gap="md" align="flex-start">
      <Title order={1}>{t.pages.notFoundTitle}</Title>
      <Text c="dimmed">{t.pages.notFoundText}</Text>
      <Button component={Link} to="/" variant="light">
        {t.pages.backHome}
      </Button>
    </Stack>
  );
}
