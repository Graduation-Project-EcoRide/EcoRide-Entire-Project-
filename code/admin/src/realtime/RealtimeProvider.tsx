import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuthToken } from '../api/client';
import { fetchMe } from '../features/auth/api';
import { t } from '../i18n/en';
import { ADMIN_EVENTS } from './events';
import { invalidateFor } from './invalidation';
import { RealtimeContext, type ConnectionStatus } from './RealtimeContext';
import { createSocket } from './socketFactory';
import { toastFor } from './toasts';

const RETRY_MS = 2000;

/**
 * The live connection of a signed-in admin (roadmap A3). It is mounted only while a session is open, so it connects after sign-in and
 * disconnects at sign-out. Events invalidate queries (AD7); a new item of the admin's queue also shows a toast with a way to it.
 * Events missed while the connection was down are never replayed by the server, so after every reconnection all data is fetched again.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = useState<ConnectionStatus>('connecting');

  useEffect(() => {
    const socket = createSocket(getAuthToken);
    let stopped = false;
    let everConnected = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const later = (action: () => void) => {
      if (retry !== null) clearTimeout(retry);
      retry = setTimeout(() => {
        if (!stopped) action();
      }, RETRY_MS);
    };

    socket.on('connect', () => {
      setStatus('connected');
      if (everConnected) void queryClient.invalidateQueries(); // after a reconnection: everything shown is fetched again
      everConnected = true;
    });

    socket.on('disconnect', (reason) => {
      setStatus('reconnecting');
      // The server closes the connection of an admin whose token it revoked or replaced, and then Socket.io does not retry by itself.
      // Reconnecting here either works (a replaced token: the new one is sent) or is refused as UNAUTHENTICATED (handled below).
      if (reason === 'io server disconnect') later(() => socket.connect());
    });

    socket.on('connect_error', (error) => {
      setStatus('reconnecting');
      if (!(error instanceof Error) || error.message !== 'UNAUTHENTICATED') return; // the server is down: Socket.io keeps trying
      // The token was refused. Ask the server over REST whether this session is really over: a 401 there ends the session for the whole
      // app (api/client), while a token that was only just replaced (a password change) is accepted and the socket simply tries again.
      // (a 401 ends the session and unmounts this provider; any other failure is simply retried)
      void fetchMe()
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => {
          later(() => socket.connect());
        });
    });

    for (const event of ADMIN_EVENTS) {
      socket.on(event, (payload) => {
        invalidateFor(queryClient, event);
        const toast = toastFor(event, payload);
        if (toast === null) return;
        const id = notifications.show({
          title: toast.title,
          message: (
            <>
              {toast.message}{' '}
              <Button
                variant="subtle"
                size="compact-xs"
                onClick={() => {
                  notifications.hide(id);
                  void navigate(toast.path);
                }}
              >
                {t.toast.open}
              </Button>
            </>
          ),
          color: 'teal',
          autoClose: 10_000,
        });
      });
    }

    return () => {
      stopped = true;
      if (retry !== null) clearTimeout(retry);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient, navigate]);

  return <RealtimeContext.Provider value={status}>{children}</RealtimeContext.Provider>;
}
