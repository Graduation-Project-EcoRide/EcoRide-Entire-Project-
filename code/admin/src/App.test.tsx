import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp, seedSession } from './test/auth';

describe('the whole app', () => {
  it('starts on the sign-in page when nobody is signed in', async () => {
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('EcoRide Admin')).toBeInTheDocument();
  });

  it('starts on the home page with the layout and the menu when a session is open', async () => {
    seedSession('support');
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
  });
});
