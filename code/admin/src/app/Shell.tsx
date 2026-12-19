import {
  AppShell,
  Badge,
  Burger,
  Group,
  NavLink,
  ScrollArea,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Fragment } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { AccountMenu } from "../features/auth/AccountMenu";
import type { Admin } from "../features/auth/AuthContext";
import { badgeFor } from "../features/dashboard/badges";
import { useCounts } from "../features/dashboard/useCounts";
import { t } from "../i18n/en";
import { ConnectionStatus } from "../realtime/ConnectionStatus";
import { RealtimeProvider } from "../realtime/RealtimeProvider";
import { modulesFor } from "./modules";
import { useCurrentAdmin } from "./useCurrentAdmin";

/**
 * The layout of every page: a header with the name and role of the signed-in admin and the account menu, a side menu with the
 * modules of the admin's role only (AD8), and the page.
 */
export function Shell({ admin }: { admin: Admin }) {
  const [opened, { toggle, close }] = useDisclosure(false);
  const { pathname } = useLocation();
  const isActive = (path: string): boolean =>
    pathname === path || pathname.startsWith(`${path}/`);
  const counts = useCounts();

  return (
    <>
      {/* the first stop of the keyboard: skips the menu (WCAG 2.4.1), visible only while it has the focus */}
      <a
        href="#main"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        {t.nav.skip}
      </a>
      <AppShell
        header={{ height: 60 }}
        navbar={{
          width: 270,
          breakpoint: "sm",
          collapsed: { mobile: !opened },
        }}
        padding="lg"
      >
        <AppShell.Header>
          <Group h="100%" px="md" justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap">
              <Burger
                opened={opened}
                onClick={toggle}
                hiddenFrom="sm"
                size="sm"
                aria-label={t.nav.openMenu}
              />
              <Text
                component={Link}
                to="/"
                fw={700}
                size="lg"
                c="teal.7"
                td="none"
              >
                {t.app.name}
              </Text>
            </Group>
            <Group gap="md" wrap="nowrap">
              <ConnectionStatus />
              <AccountMenu admin={admin} />
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="md" aria-label={t.nav.menu}>
          <AppShell.Section grow component={ScrollArea}>
            <NavLink
              component={Link}
              to="/"
              label={t.nav.home}
              active={pathname === "/"}
              onClick={close}
            />
            {modulesFor(admin.role).map((module) => {
              const badge = badgeFor(module.id, counts.data);
              const description = badge ? `badge-${module.id}` : undefined;
              return (
                <Fragment key={module.id}>
                  <NavLink
                    component={Link}
                    to={module.path}
                    label={module.label}
                    active={isActive(module.path)}
                    onClick={close}
                    {...(description
                      ? { "aria-describedby": description }
                      : {})}
                    rightSection={
                      badge ? (
                        <Group gap={4} wrap="nowrap" aria-hidden>
                          <Badge color="teal" variant="filled" size="sm">
                            {badge.waiting}
                          </Badge>
                          {badge.overdue > 0 ? (
                            <Badge color="red" variant="filled" size="sm">
                              {badge.overdue}!
                            </Badge>
                          ) : null}
                        </Group>
                      ) : undefined
                    }
                  />
                  {/* beside the link, not inside it: the numbers are the link's description ("Top-ups: 3 waiting, 1 overdue"), not part of its name */}
                  {badge ? (
                    <VisuallyHidden id={description}>
                      {t.nav.badge(badge.waiting, badge.overdue)}
                    </VisuallyHidden>
                  ) : null}
                </Fragment>
              );
            })}
          </AppShell.Section>
        </AppShell.Navbar>

        <AppShell.Main id="main" tabIndex={-1} style={{ outline: "none" }}>
          <Outlet />
        </AppShell.Main>
      </AppShell>
    </>
  );
}

/** The route element: the layout, with the admin of the session. Only reachable behind RequireAuth, so there is always one. */
export function ShellRoute() {
  const admin = useCurrentAdmin();
  return admin ? (
    <RealtimeProvider>
      <Shell admin={admin} />
    </RealtimeProvider>
  ) : null;
}
