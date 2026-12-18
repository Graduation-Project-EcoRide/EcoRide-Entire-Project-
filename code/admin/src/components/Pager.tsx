import { Button, Group, Text } from '@mantine/core';
import { t } from '../i18n/en';

/** Previous / Next for a list the server pages (`meta.hasMore`). Shown only when there is more than one page. */
export function Pager({ page, hasMore, onPage }: { page: number; hasMore: boolean; onPage: (page: number) => void }) {
  if (page <= 1 && !hasMore) return null;
  return (
    <Group role="group" aria-label={t.pager.label}>
      <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { onPage(Math.max(1, page - 1)); }}>
        {t.pager.previous}
      </Button>
      <Text size="sm">{t.pager.page(page)}</Text>
      <Button variant="default" size="xs" disabled={!hasMore} onClick={() => { onPage(page + 1); }}>
        {t.pager.next}
      </Button>
    </Group>
  );
}
