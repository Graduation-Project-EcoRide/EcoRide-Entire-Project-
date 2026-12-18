import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { RouterProvider } from 'react-router-dom';
import { makeQueryClient } from './api/queryClient';
import { makeRouter } from './app/router';
import { AuthProvider } from './features/auth/AuthProvider';
import { cssVariablesResolver, theme } from './theme';

/** `env="test"` switches Mantine's animations off, so menus and dialogs are there as soon as they open (tests only). */
export function App({ env }: { env?: 'test' }) {
  // created once per mount, so a test never shares a cache with another
  const [queryClient] = useState(makeQueryClient);
  const [router] = useState(makeRouter);
  return (
    <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} {...(env ? { env } : {})}>
      <ModalsProvider>
        <Notifications position="top-right" />
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </QueryClientProvider>
      </ModalsProvider>
    </MantineProvider>
  );
}
