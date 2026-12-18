import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * A button that opens the confirmation every state-changing action goes through (roadmap A-2.8): it says what will change, asks for the
 * reason, runs the action and shows what the server answered. `refresh` reloads what the action may have changed; it also runs when
 * the server refuses, because a refusal such as "already decided" means the page is out of date. `extra` is another field of the dialog.
 */
export function ActionButton({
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
  refresh,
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
  refresh: () => Promise<void>;
}) {
  const [opened, setOpened] = useState(false);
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
          let message: string;
          try {
            message = await run(reason);
          } catch (failure) {
            void refresh(); // the dialog shows the refusal; the page behind it catches up
            throw failure;
          }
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
