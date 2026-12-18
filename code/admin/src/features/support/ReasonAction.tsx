import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useRefreshSupport } from './useRefresh';

/**
 * A button that opens the confirmation every state-changing action goes through (roadmap A-2.8): it says what will change, asks for the
 * reason, runs the action, refreshes what changed and shows what the server answered. `extra` is for another field of the dialog.
 */
export function ReasonAction({
  label,
  ariaLabel,
  title,
  body,
  confirmLabel,
  color,
  reasonLabel,
  reasonRequired,
  confirmDisabled,
  variant = 'light',
  extra,
  run,
  onOpen,
  refreshWith,
}: {
  label: string;
  ariaLabel?: string;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  color?: string;
  reasonLabel: string;
  reasonRequired?: boolean;
  confirmDisabled?: boolean;
  variant?: 'light' | 'filled' | 'default';
  extra?: ReactNode;
  /** Does the request and returns the message to show. */
  run: (reason: string) => Promise<string>;
  onOpen?: () => void;
  /** What to refresh after the action; the Support queries by default. */
  refreshWith?: () => Promise<void>;
}) {
  const [opened, setOpened] = useState(false);
  const refreshSupport = useRefreshSupport();
  const refresh = refreshWith ?? refreshSupport;
  return (
    <>
      <Button
        size="xs"
        variant={variant}
        {...(color ? { color } : {})}
        {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
        onClick={() => {
          onOpen?.();
          setOpened(true);
        }}
      >
        {label}
      </Button>
      <ConfirmDialog
        opened={opened}
        title={title}
        confirmLabel={confirmLabel}
        {...(color ? { color } : {})}
        reasonLabel={reasonLabel}
        {...(reasonRequired === undefined ? {} : { reasonRequired })}
        {...(confirmDisabled === undefined ? {} : { confirmDisabled })}
        onClose={() => { setOpened(false); }}
        onConfirm={async (reason) => {
          const message = await run(reason);
          await refresh();
          notifications.show({ color: 'teal', autoClose: 10_000, message });
        }}
      >
        <div>{body}</div>
        {extra}
      </ConfirmDialog>
    </>
  );
}
