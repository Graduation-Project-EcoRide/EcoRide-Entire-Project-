import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../features/auth/AuthProvider';
import { ADMINS, mockCounts } from '../test/auth';
import { expectNoAxeViolations } from '../test/axe';
import { renderWithProviders } from '../test/render';
import { modulesFor, type AdminRole } from './modules';
import { Shell } from './Shell';

// The layout on its own, with the admin given directly (the whole app with the real session is tested in features/auth).
const renderShell = (role: AdminRole, route = '/') => {
  mockCounts();
  return renderWithProviders(
    <AuthProvider>
      <Routes>
        <Route element={<Shell admin={ADMINS[role]} />}>
          <Route index element={<h1>Home content</h1>} />
          <Route path="*" element={<h1>Other content</h1>} />
        </Route>
      </Routes>
    </AuthProvider>,
    { route },
  );
};

const menuLabels = () =>
  within(screen.getByRole('navigation', { name: 'Main menu' }))
    .getAllByRole('link')
    .map((link) => link.querySelector('.mantine-NavLink-label')?.textContent);
const ROLES: AdminRole[] = ['super_admin', 'support', 'finance', 'verification'];

describe('the menu', () => {
  it.each(ROLES)('shows %s only the modules of its role, after Home', (role) => {
    renderShell(role);
    expect(menuLabels()).toEqual(['Home', ...modulesFor(role).map((m) => m.label)]);
  });

  it('never shows a module of another role', () => {
    renderShell('finance');
    for (const other of ['Driver verification', 'Support tickets', 'Users', 'Settings', 'Admins', 'Audit log']) expect(menuLabels()).not.toContain(other);
  });

  it('marks the page that is open', () => {
    renderShell('finance', '/finance/topups');
    expect(screen.getByRole('link', { name: 'Top-ups' })).toHaveAttribute('data-active', 'true');
    expect(screen.getByRole('link', { name: 'Withdrawals' })).not.toHaveAttribute('data-active');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('data-active');
  });
});

describe('the header', () => {
  it('shows the name and the role of the admin', () => {
    renderShell('support');
    const button = screen.getByRole('button', { name: /Account menu/ });
    expect(within(button).getByText('Support Admin')).toBeInTheDocument();
    expect(within(button).getByText('Support')).toBeInTheDocument();
  });

  it('has the name of the application as a link home', () => {
    renderShell('support');
    expect(screen.getByRole('link', { name: 'EcoRide Admin' })).toHaveAttribute('href', '/');
  });
});

describe('accessibility', () => {
  it('has no axe violations, for each role', async () => {
    for (const role of ROLES) {
      const { container, unmount } = renderShell(role);
      await expectNoAxeViolations(container);
      unmount();
    }
  });
});
