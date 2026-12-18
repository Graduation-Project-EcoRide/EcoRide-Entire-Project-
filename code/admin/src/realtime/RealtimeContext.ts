import { createContext, useContext } from 'react';

/** `connecting` before the first connection, `connected`, and `reconnecting` after it was lost (or could not be made). */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export const RealtimeContext = createContext<ConnectionStatus>('connected');

/** The state of the live connection. Outside the provider it reads `connected`, so a screen can be rendered on its own. */
export const useConnectionStatus = (): ConnectionStatus => useContext(RealtimeContext);
