import { Alert, Button, Group, Stack, Textarea } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { errorText } from '../api/errors';
import { t } from '../i18n/en';
import { AppModal } from './AppModal';

export interface ConfirmDialogProps {
  opened: boolean;
  title: string;
  /** What will change, and for whom (roadmap A-2.8): the dialog says it in words. */
  children: ReactNode;
  confirmLabel: string;
  color?: string;
  /** When given, the admin must write a reason (the backend asks for one on most actions) and it is passed to `onConfirm`. */
  reasonLabel?: string;
  /** False when the text is optional (an approval note): the field is still shown but may stay empty. Default true. */
  reasonRequired?: boolean;
  /** The longest text the backend accepts for this field. Default 500 (a reason). */
  maxReason?: number;
  /** True while another field of the dialog (a chosen reason code) is not valid yet. */
  confirmDisabled?: boolean;
  /** Runs the action. A failure stays in the dialog with the server's reason; success closes it through `onClose`. */
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}

const MAX_REASON = 500; // the backend's limit for a reason

function DialogBody({ children, confirmLabel, color = 'teal', reasonLabel, reasonRequired = true, maxReason = MAX_REASON, confirmDisabled = false, onConfirm, onClose, onBusy }: Omit<ConfirmDialogProps, 'opened' | 'title'> & { onBusy: (busy: boolean) => void }) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const confirm = async () => {
    const trimmed = reason.trim();
    if (reasonLabel !== undefined && reasonRequired && trimmed === '') {
      setReasonError(t.dialog.reasonRequired);
      return;
    }
    setBusy(true);
    onBusy(true);
    setError(null);
    try {
      await onConfirm(trimmed);
      onBusy(false);
      onClose();
    } catch (failure) {
      setError(failure);
      setBusy(false);
      onBusy(false);
    }
  };

  return (
    <Stack gap="md">
      {children}
      {reasonLabel !== undefined ? (
        <Textarea
          label={reasonLabel}
          required={reasonRequired}
          autosize
          minRows={2}
          maxLength={maxReason}
          value={reason}
          error={reasonError}
          disabled={busy}
          onChange={(event) => {
            setReason(event.currentTarget.value);
            setReasonError(null);
          }}
          data-autofocus
        />
      ) : null}
      {error !== null ? (
        <Alert color="red" role="alert">
          {errorText(error)}
        </Alert>
      ) : null}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose} disabled={busy}>
          {t.dialog.cancel}
        </Button>
        {/* disabled and showing progress while the request runs, so it cannot be pressed twice (roadmap A-2.8) */}
        <Button color={color} onClick={() => void confirm()} loading={busy} disabled={confirmDisabled} data-autofocus={reasonLabel === undefined ? true : undefined}>
          {confirmLabel}
        </Button>
      </Group>
    </Stack>
  );
}

/** The confirmation every action that changes something goes through (roadmap A-2.8). Its state is fresh each time it opens. */
export function ConfirmDialog({ opened, title, onClose, ...body }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <AppModal opened={opened} onClose={onClose} title={title} locked={busy}>
      <DialogBody {...body} onClose={onClose} onBusy={setBusy} />
    </AppModal>
  );
}
