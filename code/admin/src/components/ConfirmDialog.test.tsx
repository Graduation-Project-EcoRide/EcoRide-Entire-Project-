import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors';
import { expectNoAxeViolations } from '../test/axe';
import { theme } from '../theme';
import { ConfirmDialog } from './ConfirmDialog';

function Harness({ onConfirm, reasonLabel }: { onConfirm: (reason: string) => Promise<void>; reasonLabel?: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <MantineProvider theme={theme} env="test">
      <button
        onClick={() => {
          setOpened(true);
        }}
      >
        Open
      </button>
      <ConfirmDialog
        opened={opened}
        title="Suspend this user?"
        confirmLabel="Suspend"
        color="red"
        {...(reasonLabel !== undefined ? { reasonLabel } : {})}
        onConfirm={onConfirm}
        onClose={() => {
          setOpened(false);
        }}
      >
        <p>Lina Haddad can no longer sign in.</p>
      </ConfirmDialog>
    </MantineProvider>
  );
}

describe('the confirmation dialog', () => {
  it('names what will change, runs the action on confirm and closes', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(<Harness onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspend this user?' });
    expect(dialog).toHaveTextContent('Lina Haddad can no longer sign in.');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onConfirm).toHaveBeenCalledWith('');
  });

  it('does nothing when cancelled', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(<Harness onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('needs a reason when it asks for one, and passes it trimmed', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    render(<Harness onConfirm={onConfirm} reasonLabel="Reason" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await within(dialog).findByText('A reason is required.')).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText(/Reason/), '   Confirmed policy violation  ');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith('Confirmed policy violation');
    });
  });

  it('cannot be pressed twice while the request runs, and cannot be closed', async () => {
    let finish: () => void = () => undefined;
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<Harness onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    await user.click(confirm);
    await waitFor(() => {
      expect(confirm).toBeDisabled();
    });
    await user.click(confirm);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('stays open and shows the server’s refusal; the admin can try again', async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new ApiError(409, 'INVALID_ACCOUNT_STATE', 'The account is banned.')).mockResolvedValueOnce(undefined);
    render(<Harness onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The account is not in a state that allows this');
    await user.click(within(dialog).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('starts fresh every time it opens', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError(409, 'NOT_PENDING', 'x'));
    render(<Harness onConfirm={onConfirm} reasonLabel="Reason" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.type(within(screen.getByRole('dialog')).getByLabelText(/Reason/), 'first');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Suspend' }));
    await within(screen.getByRole('dialog')).findByRole('alert');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(within(screen.getByRole('dialog')).getByLabelText(/Reason/)).toHaveValue('');
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    render(<Harness onConfirm={() => Promise.resolve()} reasonLabel="Reason" />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open' }));
    await expectNoAxeViolations(document.body);
  });
});
