import { Avatar, Badge, Button, Group, Popover, Stack, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { t } from '../../i18n/en';
import type { Admin } from './AuthContext';
import { useAuth } from './AuthContext';
import { ChangePasswordModal } from './ChangePasswordModal';

// the neutral buttons use the page's text colour: Mantine's default grey for a subtle button is 3.5:1 on white (found by axe in a real browser)
const plainButton = { label: { color: 'var(--mantine-color-text)' } } as const;

const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

/** The name, the role and the account actions of the signed-in admin (roadmap A2, step 3). */
export function AccountMenu({ admin }: { admin: Admin }) {
  const { signOut, logOutEverywhere } = useAuth();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [everywhereOpen, setEverywhereOpen] = useState(false);

  // every action closes the panel first, so focus goes back to the button before a dialog or the sign-in page takes over
  const act = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <>
      {/*
        A disclosure, not an ARIA "menu": a button that opens a panel of ordinary buttons. (Mantine's Menu puts an empty focusable
        helper inside its role="menu", which axe reports as critical.) The panel stays inside the header, so it is inside the page's
        landmarks; Escape closes it and focus returns to the button.
      */}
      <Popover opened={open} onChange={setOpen} position="bottom-end" width={240} withinPortal={false} shadow="md" returnFocus>
        <Popover.Target>
          {/* The button is named by its content: "Account menu" (hidden) + the name + the role, so its name contains what is visible (WCAG 2.5.3) */}
          <UnstyledButton
            ref={toggleRef}
            aria-expanded={open}
            onClick={() => {
              setOpen((current) => !current);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false); // the panel itself handles Escape when focus is inside it
            }}
          >
            <VisuallyHidden>{t.header.account}</VisuallyHidden>
            <Group gap="sm" wrap="nowrap">
              <div style={{ textAlign: 'right' }}>
                <Text size="sm" fw={600} lh={1.2}>
                  {admin.fullName}
                </Text>
                <Badge size="xs" variant="light" mt={2}>
                  {t.roles[admin.role]}
                </Badge>
              </div>
              <Avatar color="teal" radius="xl" size="md" aria-hidden>
                {initials(admin.fullName)}
              </Avatar>
            </Group>
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown p={4}>
          <Stack gap={2}>
            <Button variant="subtle" color="gray" styles={plainButton} justify="flex-start" fullWidth onClick={() => { act(() => { setPasswordOpen(true); }); }}>
              {t.header.changePassword}
            </Button>
            <Button variant="subtle" color="gray" styles={plainButton} justify="flex-start" fullWidth onClick={() => { act(() => { signOut(); }); }}>
              {t.header.logOut}
            </Button>
            <Button variant="subtle" color="red" justify="flex-start" fullWidth onClick={() => { act(() => { setEverywhereOpen(true); }); }}>
              {t.header.logOutEverywhere}
            </Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <ChangePasswordModal
        opened={passwordOpen}
        onClose={() => {
          setPasswordOpen(false);
          toggleRef.current?.focus(); // the button that opened the dialog is gone (the panel closed), so focus goes back to this one
        }}
      />
      <ConfirmDialog
        opened={everywhereOpen}
        title={t.auth.logOutEverywhereTitle}
        confirmLabel={t.header.logOutEverywhere}
        color="red"
        onConfirm={logOutEverywhere}
        onClose={() => {
          setEverywhereOpen(false);
          toggleRef.current?.focus();
        }}
      >
        <Text size="sm">{t.auth.logOutEverywhereText}</Text>
      </ConfirmDialog>
    </>
  );
}
