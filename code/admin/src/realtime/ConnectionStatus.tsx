import { Badge, VisuallyHidden } from '@mantine/core';
import { t } from '../i18n/en';
import { useConnectionStatus } from './RealtimeContext';

/**
 * Says so when the live connection is lost, because then new work no longer appears by itself. It shows nothing while connected (and
 * while the first connection is being made), and tells assistive technology politely when it appears.
 */
export function ConnectionStatus() {
  const status = useConnectionStatus();
  return (
    <div role="status" aria-live="polite">
      {status === 'reconnecting' ? (
        <>
          <Badge color="yellow" variant="light" c="dark.9">
            {t.live.reconnecting}
          </Badge>
          <VisuallyHidden>{t.live.reconnectingLong}</VisuallyHidden>
        </>
      ) : null}
    </div>
  );
}
