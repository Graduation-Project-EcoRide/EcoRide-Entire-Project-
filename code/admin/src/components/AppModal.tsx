import { Modal } from '@mantine/core';
import type { ReactNode } from 'react';
import { t } from '../i18n/en';

/**
 * The one dialog of the dashboard. It is Mantine's modal built from its parts for two accessibility reasons that the ready-made
 * `<Modal title>` cannot fix: its close button has no name (a screen reader says only "button"), and its title bar is a `<header>`,
 * which assistive technology counts as a second banner of the page. Here the close button is named and the title bar is a `div`.
 * Focus is trapped inside and returns to the control that opened it when it closes.
 */
export function AppModal({
  opened,
  onClose,
  title,
  children,
  locked = false,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** While true (a request is running) the dialog cannot be closed by Escape, a click outside or the close button. */
  locked?: boolean;
}) {
  return (
    <Modal.Root opened={opened} onClose={onClose} centered trapFocus returnFocus closeOnEscape={!locked} closeOnClickOutside={!locked}>
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header component="div">
          <Modal.Title>{title}</Modal.Title>
          <Modal.CloseButton aria-label={t.dialog.close} disabled={locked} />
        </Modal.Header>
        <Modal.Body>{children}</Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}
